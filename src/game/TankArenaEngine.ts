import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildBattlefieldEnvironment } from './environment';
import { buildPlayerTankRig } from './tankModel';
import { TreadDustPool } from './dustPool';
import { BallisticEffectsPool } from './effectsPool';
import { tankSound } from './sound';
import { groundHeightAt } from './terrain';
import {
  BALLISTICS_PARAMS,
  CameraMode,
  ChaseCameraState,
  ReloadState,
  ShellImpact,
  TANK_PARAMS,
  TankState,
  aimAnglesToWorldPoint,
  createInitialCameraState,
  createInitialReloadState,
  createInitialTankState,
  normalizeAngle,
  spawnShell,
  stepChaseCamera,
  stepGunnerCamera,
  stepReload,
  stepShells,
  stepTankPhysics,
  stepTurretAim,
  tankHeadingDegrees,
  triggerReload,
} from './physics';

export type GamePhase = 'title' | 'playing' | 'paused';

export interface HudTelemetry {
  speedKmh: number;
  headingDeg: number;
  turretHeadingDeg: number;
  reverse: boolean;
  cameraMode: CameraMode;
  reloadReady: boolean;
  reloadRemaining: number;
}

export interface EngineCallbacks {
  onPhaseChange: (phase: GamePhase) => void;
  onHudUpdate: (telemetry: HudTelemetry) => void;
  onReloadBarFrame?: (progress: number, ready: boolean) => void;
  onContextLostChange?: (lost: boolean) => void;
}

const _raycaster = new THREE.Raycaster();
const _mouseNdc = new THREE.Vector2(0, 0);
const _aimPoint = new THREE.Vector3();
const _gunnerEye = new THREE.Vector3();
const _gunnerLook = new THREE.Vector3();
const _muzzlePos = new THREE.Vector3();
const _muzzleDir = new THREE.Vector3();
const _impactsScratch: ShellImpact[] = [];

function isSoftwareRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function raymarchCursorToWorld(
  camera: THREE.PerspectiveCamera,
  ndc: THREE.Vector2,
  out: THREE.Vector3,
): void {
  _raycaster.setFromCamera(ndc, camera);
  const origin = _raycaster.ray.origin;
  const dir = _raycaster.ray.direction;

  const maxDist = 155;
  const step = 5;
  let prevT = 4;

  for (let t = 6; t <= maxDist; t += step) {
    const x = origin.x + dir.x * t;
    const y = origin.y + dir.y * t;
    const z = origin.z + dir.z * t;
    if (y <= groundHeightAt(x, z)) {
      let lo = prevT;
      let hi = t;
      for (let b = 0; b < 5; b++) {
        const mid = (lo + hi) * 0.5;
        const mx = origin.x + dir.x * mid;
        const my = origin.y + dir.y * mid;
        const mz = origin.z + dir.z * mid;
        if (my <= groundHeightAt(mx, mz)) {
          hi = mid;
        } else {
          lo = mid;
        }
      }
      const hitT = (lo + hi) * 0.5;
      out.set(
        origin.x + dir.x * hitT,
        origin.y + dir.y * hitT,
        origin.z + dir.z * hitT,
      );
      return;
    }
    prevT = t;
  }

  const skyT = 135;
  out.set(
    origin.x + dir.x * skyT,
    origin.y + dir.y * skyT,
    origin.z + dir.z * skyT,
  );
}

/**
 * Three.js battlefield, independent turret aiming, main gun ballistics, and driving engine.
 */
export class TankArenaEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly muzzleLight: THREE.PointLight;
  private readonly envMap: THREE.Texture | null;
  private readonly env: ReturnType<typeof buildBattlefieldEnvironment>;
  private readonly tankRig: ReturnType<typeof buildPlayerTankRig>;
  private readonly dustPool: TreadDustPool;
  private readonly effectsPool: BallisticEffectsPool;
  private readonly skyDome: THREE.Mesh;

  private phase: GamePhase = 'title';
  private cameraMode: CameraMode = 'chase';
  private tankState: TankState;
  private camState: ChaseCameraState;
  private reloadState: ReloadState;
  private readonly keysPressed = new Set<string>();

  // Cursor aiming state
  private chaseAimActive = false;
  private gunnerTargetYaw = 0;
  private gunnerTargetPitch = 0.03;
  private lastPointerX: number | null = null;
  private lastPointerY: number | null = null;

  // Firing juice state
  private recoilOffset = 0;
  private flashIntensity = 0;
  private cameraTrauma = 0;
  private shakeSeed = 0;

  private frameId = 0;
  private isTimerId = false;
  private disposed = false;
  private contextLost = false;
  private lastTimestamp = 0;
  private titleOrbitAngle = 0.45;
  private hudEmitAccum = 0;
  private lastHudSpeed = -999;
  private lastHudHeading = -999;
  private lastHudTurretHeading = -999;
  private lastHudCameraMode: CameraMode | '' = '';
  private lastHudReloadReady: boolean | null = null;
  private lastHudReloadTenths = -1;

  private readonly onResizeBound: () => void;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onMouseDownBound: (e: MouseEvent) => void;
  private readonly onContextMenuBound: (e: MouseEvent) => void;
  private readonly onBlurBound: () => void;
  private readonly onVisibilityBound: () => void;
  private readonly onContextLostBound: (e: Event) => void;
  private readonly onContextRestoredBound: () => void;

  constructor(container: HTMLElement, callbacks: EngineCallbacks, initialPhase: GamePhase = 'title') {
    this.container = container;
    this.callbacks = callbacks;
    this.phase = initialPhase;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'default',
    });
    const gl = this.renderer.getContext();
    this.isSoftwareGl = isSoftwareRenderer(gl);

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'tank-arena-canvas');
    container.appendChild(this.renderer.domElement);

    const horizonHex = 0xd7c7a9;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(horizonHex);
    this.scene.fog = new THREE.FogExp2(horizonHex, 0.0054);

    if (!gl.isContextLost()) {
      const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
      this.envMap = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environment = this.envMap;
      pmremGenerator.dispose();
    } else {
      this.envMap = null;
      this.contextLost = true;
    }

    this.skyDome = this.createSkyDome();
    this.scene.add(this.skyDome);

    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.2, 420);

    const hemi = new THREE.HemisphereLight(0xb8cde0, 0x8d7654, 0.9);
    hemi.position.set(0, 60, 0);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff0d4, 2.25);
    this.sunLight.position.set(48, 56, 36);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 160;
    const d = 44;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rimLight = new THREE.DirectionalLight(0xaac3db, 0.45);
    rimLight.position.set(-40, 22, -45);
    this.scene.add(rimLight);

    this.muzzleLight = new THREE.PointLight(0xffbe55, 0, 18, 2);
    this.scene.add(this.muzzleLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.env = buildBattlefieldEnvironment(maxAniso);
    this.scene.add(this.env.group);

    this.tankRig = buildPlayerTankRig();
    this.scene.add(this.tankRig.root);

    this.dustPool = new TreadDustPool();
    this.scene.add(this.dustPool.mesh);

    this.effectsPool = new BallisticEffectsPool();
    this.scene.add(this.effectsPool.group);

    this.tankState = createInitialTankState(groundHeightAt);
    this.camState = createInitialCameraState(this.tankState);
    this.reloadState = createInitialReloadState();
    this.syncTankAndCameraImmediate();

    this.onResizeBound = this.handleResize.bind(this);
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onMouseDownBound = this.handleMouseDown.bind(this);
    this.onContextMenuBound = (e: MouseEvent) => e.preventDefault();
    this.onBlurBound = this.clearHeldInputs.bind(this);
    this.onVisibilityBound = () => {
      if (document.hidden) this.clearHeldInputs();
    };
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      if (this.isTimerId) {
        window.clearTimeout(this.frameId);
      } else {
        window.cancelAnimationFrame(this.frameId);
      }
      this.callbacks.onContextLostChange?.(true);
    };
    this.onContextRestoredBound = () => {
      this.contextLost = false;
      this.callbacks.onContextLostChange?.(false);
      this.lastTimestamp = performance.now();
      this.scheduleNextFrame(true);
    };

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDownBound);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenuBound);
    window.addEventListener('blur', this.onBlurBound);
    document.addEventListener('visibilitychange', this.onVisibilityBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.emitHud(true);
    this.callbacks.onReloadBarFrame?.(1, true);
    this.lastTimestamp = performance.now();
    this.scheduleNextFrame(true);
  }

  private createSkyDome(): THREE.Mesh {
    const geo = new THREE.SphereGeometry(290, 24, 14);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const horizon = new THREE.Color('#d7c7a9');
    const midSky = new THREE.Color('#b6c8d2');
    const zenith = new THREE.Color('#7fa0bd');
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = THREE.MathUtils.clamp(y / 290, 0, 1);
      if (t < 0.25) {
        c.copy(horizon).lerp(midSky, t / 0.25);
      } else {
        c.copy(midSky).lerp(zenith, (t - 0.25) / 0.75);
      }
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -1;
    return mesh;
  }

  public setPhase(next: GamePhase): void {
    if (this.phase === next) return;
    this.phase = next;
    this.clearHeldInputs();
    this.lastPointerX = null;
    this.lastPointerY = null;
    if (next === 'playing') {
      if (this.cameraMode === 'chase') {
        this.camState = createInitialCameraState(this.tankState);
      }
      this.lastTimestamp = performance.now();
    }
    this.callbacks.onPhaseChange(next);
  }

  public toggleCameraMode(): void {
    const next: CameraMode = this.cameraMode === 'chase' ? 'gunner' : 'chase';
    this.setCameraMode(next);
  }

  public setCameraMode(mode: CameraMode): void {
    if (this.cameraMode === mode) return;
    this.cameraMode = mode;
    this.lastPointerX = null;
    this.lastPointerY = null;

    if (mode === 'gunner') {
      this.gunnerTargetYaw = this.tankState.turretWorldYaw;
      this.gunnerTargetPitch = this.tankState.barrelPitch;
      this.chaseAimActive = false;
    } else {
      this.chaseAimActive = false;
    }
    this.emitHud(true);
  }

  public resetTank(): void {
    this.tankState = createInitialTankState(groundHeightAt);
    this.cameraMode = 'chase';
    this.chaseAimActive = false;
    this.gunnerTargetYaw = 0;
    this.gunnerTargetPitch = 0.03;
    this.lastPointerX = null;
    this.lastPointerY = null;
    this.reloadState = createInitialReloadState();
    this.recoilOffset = 0;
    this.flashIntensity = 0;
    this.cameraTrauma = 0;
    this.muzzleLight.intensity = 0;
    this.effectsPool.clearAll();
    this.camState = createInitialCameraState(this.tankState);
    this.clearHeldInputs();
    this.syncTankAndCameraImmediate();
    this.emitHud(true);
    this.callbacks.onReloadBarFrame?.(1, true);
  }

  private tryFireMainGun(): void {
    if (this.phase !== 'playing') return;
    if (!triggerReload(this.reloadState)) return;

    this.tankRig.updateFromState(
      this.tankState.x,
      this.tankState.y,
      this.tankState.z,
      this.tankState.yaw,
      this.tankState.turretWorldYaw,
      this.tankState.barrelPitch,
      this.tankState.pitch,
      this.tankState.roll,
      this.tankState.trackDistance,
      this.tankState.angularVelocity,
      0,
      0,
    );
    this.tankRig.getMuzzlePose(_muzzlePos, _muzzleDir);

    spawnShell(
      this.effectsPool.shells,
      _muzzlePos.x,
      _muzzlePos.y,
      _muzzlePos.z,
      _muzzleDir.x,
      _muzzleDir.y,
      _muzzleDir.z,
      BALLISTICS_PARAMS.muzzleSpeed,
    );

    this.recoilOffset = 0.48;
    this.flashIntensity = 1.0;
    this.cameraTrauma = Math.min(1.0, this.cameraTrauma + 0.38);
    this.muzzleLight.position.copy(_muzzlePos);
    this.muzzleLight.intensity = 5.0;

    tankSound.playCannonFire();
    this.effectsPool.syncVisuals(0);
    this.emitHud(true);
    this.callbacks.onReloadBarFrame?.(0, false);
  }

  private clearHeldInputs(): void {
    this.keysPressed.clear();
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.phase !== 'playing') return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    if (this.cameraMode === 'chase') {
      _mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.chaseAimActive = true;
    } else {
      let dx = 0;
      let dy = 0;
      if (this.lastPointerX !== null && this.lastPointerY !== null) {
        dx = e.clientX - this.lastPointerX;
        dy = e.clientY - this.lastPointerY;
      }
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      this.gunnerTargetYaw = normalizeAngle(this.gunnerTargetYaw - dx * 0.0022);
      this.gunnerTargetPitch = THREE.MathUtils.clamp(
        this.gunnerTargetPitch - dy * 0.0018,
        TANK_PARAMS.minBarrelPitch,
        TANK_PARAMS.maxBarrelPitch,
      );
    }
  }

  private handleMouseDown(e: MouseEvent): void {
    if (this.phase !== 'playing') return;
    if (e.target !== this.renderer.domElement) return;

    if (e.button === 0) {
      this.tryFireMainGun();
    } else if (e.button === 2) {
      e.preventDefault();
      this.toggleCameraMode();
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;

    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (this.phase === 'title') {
      if (
        code === 'Enter' ||
        code === 'Space' ||
        code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight'
      ) {
        this.setPhase('playing');
        if (code !== 'Enter' && code !== 'Space') {
          this.keysPressed.add(code);
        }
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (!e.repeat) {
        this.setPhase(this.phase === 'playing' ? 'paused' : 'playing');
      }
      return;
    }

    if (this.phase === 'playing' && !e.repeat) {
      if (code === 'KeyR') {
        this.resetTank();
        return;
      }
      if (code === 'KeyV' || code === 'ShiftLeft' || code === 'ShiftRight') {
        this.toggleCameraMode();
        return;
      }
    }

    if (this.phase === 'playing') {
      this.keysPressed.add(code);
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysPressed.delete(e.code);
  }

  private readControls(): { throttle: number; steer: number } {
    const up = this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp');
    const down = this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown');
    const left = this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft');
    const right = this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight');

    return {
      throttle: (up ? 1 : 0) - (down ? 1 : 0),
      steer: (left ? 1 : 0) - (right ? 1 : 0),
    };
  }

  private syncTankAndCameraImmediate(): void {
    this.tankRig.updateFromState(
      this.tankState.x,
      this.tankState.y,
      this.tankState.z,
      this.tankState.yaw,
      this.tankState.turretWorldYaw,
      this.tankState.barrelPitch,
      this.tankState.pitch,
      this.tankState.roll,
      this.tankState.trackDistance,
      this.tankState.angularVelocity,
      this.recoilOffset,
      this.flashIntensity,
    );

    if (Math.abs(this.camera.fov - this.camState.fov) > 0.05) {
      this.camera.fov = this.camState.fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.set(this.camState.x, this.camState.y, this.camState.z);
    this.camera.lookAt(this.camState.lookX, this.camState.lookY, this.camState.lookZ);

    this.sunLight.position.set(this.tankState.x + 48, 56, this.tankState.z + 36);
    this.sunLight.target.position.set(this.tankState.x, this.tankState.y, this.tankState.z);
    this.sunLight.target.updateMatrixWorld();
  }

  private emitHud(force = false): void {
    const speedKmh = Math.round(Math.abs(this.tankState.forwardSpeed) * 3.6);
    const headingDeg = tankHeadingDegrees(this.tankState.yaw);
    const turretHeadingDeg = tankHeadingDegrees(this.tankState.turretWorldYaw);
    const reverse = this.tankState.forwardSpeed < -0.3;
    const reloadReady = this.reloadState.remaining <= 0.0001;
    const reloadTenths = Math.ceil(this.reloadState.remaining * 10);

    if (
      force ||
      speedKmh !== this.lastHudSpeed ||
      headingDeg !== this.lastHudHeading ||
      turretHeadingDeg !== this.lastHudTurretHeading ||
      this.cameraMode !== this.lastHudCameraMode ||
      reloadReady !== this.lastHudReloadReady ||
      reloadTenths !== this.lastHudReloadTenths
    ) {
      this.lastHudSpeed = speedKmh;
      this.lastHudHeading = headingDeg;
      this.lastHudTurretHeading = turretHeadingDeg;
      this.lastHudCameraMode = this.cameraMode;
      this.lastHudReloadReady = reloadReady;
      this.lastHudReloadTenths = reloadTenths;
      this.callbacks.onHudUpdate({
        speedKmh,
        headingDeg,
        turretHeadingDeg,
        reverse,
        cameraMode: this.cameraMode,
        reloadReady,
        reloadRemaining: reloadTenths / 10,
      });
    }
  }

  private tick = (): void => {
    if (this.disposed || this.contextLost) return;
    if (this.renderer.getContext().isContextLost()) {
      this.contextLost = true;
      this.callbacks.onContextLostChange?.(true);
      return;
    }

    const now = performance.now();
    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    const frameDt = Math.min(Math.max(rawDt, 0.001), 0.22);
    const dt = Math.min(frameDt, 0.05);

    if (this.phase === 'title') {
      this.titleOrbitAngle += frameDt * 0.16;
      const dist = 12.2;
      const cx = this.tankState.x + Math.sin(this.titleOrbitAngle) * dist;
      const cz = this.tankState.z + Math.cos(this.titleOrbitAngle) * dist;
      const cy = Math.max(
        this.tankState.y + 4.4,
        groundHeightAt(cx, cz) + 1.8,
      );
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(this.tankState.x, this.tankState.y + 1.4, this.tankState.z - 1.5);
    } else if (this.phase === 'playing') {
      const input = this.readControls();
      const subSlices = Math.max(1, Math.ceil(frameDt / 0.045));
      const sliceDt = frameDt / subSlices;

      for (let s = 0; s < subSlices; s++) {
        stepTankPhysics(this.tankState, input, this.env.obstacles, groundHeightAt, sliceDt);

        if (this.cameraMode === 'chase') {
          if (this.chaseAimActive) {
            raymarchCursorToWorld(this.camera, _mouseNdc, _aimPoint);
            const desired = aimAnglesToWorldPoint(
              this.tankState,
              _aimPoint.x,
              _aimPoint.y,
              _aimPoint.z,
            );
            stepTurretAim(this.tankState, desired.yaw, desired.pitch, sliceDt);
          }
        } else {
          stepTurretAim(this.tankState, this.gunnerTargetYaw, this.gunnerTargetPitch, sliceDt);
        }

        // Step airborne shells and spawn terrain/obstacle impact puffs
        const impacts = stepShells(
          this.effectsPool.shells,
          this.env.obstacles,
          groundHeightAt,
          sliceDt,
          _impactsScratch,
        );
        for (let i = 0; i < impacts.length; i++) {
          this.effectsPool.spawnImpactBurst(impacts[i]);
        }
      }

      // Decay firing recoil, muzzle flash, and camera trauma
      if (this.recoilOffset > 0.001) {
        this.recoilOffset *= Math.exp(-7.5 * frameDt);
      } else {
        this.recoilOffset = 0;
      }

      if (this.flashIntensity > 0.01) {
        this.flashIntensity = Math.max(0, this.flashIntensity - frameDt * 11.5);
        this.muzzleLight.intensity = this.flashIntensity * 5.0;
      } else {
        this.flashIntensity = 0;
        this.muzzleLight.intensity = 0;
      }

      if (this.cameraTrauma > 0) {
        this.cameraTrauma = Math.max(0, this.cameraTrauma - frameDt * 1.9);
      }

      // Step reload timer in real wall-clock time (sub-sliced to avoid clamping bias)
      let reloadJustFinished = false;
      let reloadProgress = 1;
      let reloadReady = true;
      for (let s = 0; s < subSlices; s++) {
        const reloadRes = stepReload(this.reloadState, sliceDt);
        if (reloadRes.justFinished) reloadJustFinished = true;
        reloadProgress = reloadRes.progress;
        reloadReady = reloadRes.ready;
      }
      if (reloadJustFinished) {
        tankSound.playReloadReady();
      }
      this.callbacks.onReloadBarFrame?.(reloadProgress, reloadReady);

      this.effectsPool.syncVisuals(frameDt);

      this.tankRig.updateFromState(
        this.tankState.x,
        this.tankState.y,
        this.tankState.z,
        this.tankState.yaw,
        this.tankState.turretWorldYaw,
        this.tankState.barrelPitch,
        this.tankState.pitch,
        this.tankState.roll,
        this.tankState.trackDistance,
        this.tankState.angularVelocity,
        this.recoilOffset,
        this.flashIntensity,
      );

      if (this.cameraMode === 'chase') {
        stepChaseCamera(this.camState, this.tankState, groundHeightAt, dt);
      } else {
        this.tankRig.getGunnerSightPose(_gunnerEye, _gunnerLook);
        stepGunnerCamera(
          this.camState,
          _gunnerEye.x,
          _gunnerEye.y,
          _gunnerEye.z,
          _gunnerLook.x,
          _gunnerLook.y,
          _gunnerLook.z,
          dt,
        );
      }

      this.dustPool.update(
        frameDt,
        this.tankState.x,
        this.tankState.y,
        this.tankState.z,
        this.tankState.yaw,
        this.tankState.forwardSpeed,
        this.tankState.angularVelocity,
      );

      if (Math.abs(this.camera.fov - this.camState.fov) > 0.05) {
        this.camera.fov = this.camState.fov;
        this.camera.updateProjectionMatrix();
      }

      // Apply subtle trauma * trauma camera shake on firing
      let shakeX = 0;
      let shakeY = 0;
      if (this.cameraTrauma > 0.001) {
        this.shakeSeed += dt * 42;
        const mag = this.cameraTrauma * this.cameraTrauma * (this.cameraMode === 'gunner' ? 0.045 : 0.14);
        shakeX = Math.sin(this.shakeSeed * 1.7) * mag;
        shakeY = Math.cos(this.shakeSeed * 2.3) * mag;
      }

      this.camera.position.set(
        this.camState.x + shakeX,
        this.camState.y + shakeY,
        this.camState.z,
      );
      this.camera.lookAt(
        this.camState.lookX + shakeX * 0.5,
        this.camState.lookY + shakeY * 0.5,
        this.camState.lookZ,
      );

      this.sunLight.position.set(this.tankState.x + 48, 56, this.tankState.z + 36);
      this.sunLight.target.position.set(this.tankState.x, this.tankState.y, this.tankState.z);
      this.sunLight.target.updateMatrixWorld();

      this.hudEmitAccum += frameDt;
      if (this.hudEmitAccum >= 0.08) {
        this.hudEmitAccum = 0;
        this.emitHud(false);
      }
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame(false);
  };

  private scheduleNextFrame(initial: boolean): void {
    if (this.disposed || this.contextLost) return;

    if (initial) {
      this.isTimerId = false;
      this.frameId = window.requestAnimationFrame(this.tick);
      return;
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.isTimerId = false;
      this.frameId = window.requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl.isContextLost()) {
      this.contextLost = true;
      this.callbacks.onContextLostChange?.(true);
      return;
    }
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed || this.contextLost || gl.isContextLost()) {
          if (sync && !gl.isContextLost()) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.isTimerId = true;
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.isTimerId = true;
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.isTimerId = true;
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.isTimerId = true;
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.isTimerId) {
      window.clearTimeout(this.frameId);
    } else {
      window.cancelAnimationFrame(this.frameId);
    }

    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDownBound);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenuBound);
    window.removeEventListener('blur', this.onBlurBound);
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.env.dispose();
    this.tankRig.dispose();
    this.dustPool.dispose();
    this.effectsPool.dispose();
    this.skyDome.geometry.dispose();
    (this.skyDome.material as THREE.Material).dispose();
    if (this.envMap) {
      this.envMap.dispose();
    }
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
