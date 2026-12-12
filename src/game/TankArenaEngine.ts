import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildBattlefieldEnvironment } from './environment';
import { buildPlayerTankRig } from './tankModel';
import { TreadDustPool } from './dustPool';
import { groundHeightAt } from './terrain';
import {
  ChaseCameraState,
  TankState,
  createInitialCameraState,
  createInitialTankState,
  stepChaseCamera,
  stepTankPhysics,
  tankHeadingDegrees,
} from './physics';

export type GamePhase = 'title' | 'playing' | 'paused';

export interface HudTelemetry {
  speedKmh: number;
  headingDeg: number;
  reverse: boolean;
}

export interface EngineCallbacks {
  onPhaseChange: (phase: GamePhase) => void;
  onHudUpdate: (telemetry: HudTelemetry) => void;
  onContextLostChange?: (lost: boolean) => void;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Self-contained Three.js battlefield & tank driving engine.
 */
export class TankArenaEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly envMap: THREE.Texture;
  private readonly env: ReturnType<typeof buildBattlefieldEnvironment>;
  private readonly tankRig: ReturnType<typeof buildPlayerTankRig>;
  private readonly dustPool: TreadDustPool;
  private readonly skyDome: THREE.Mesh;

  private phase: GamePhase = 'title';
  private tankState: TankState;
  private camState: ChaseCameraState;
  private readonly keysPressed = new Set<string>();

  private frameId = 0;
  private isTimerId = false;
  private disposed = false;
  private lastTimestamp = 0;
  private titleOrbitAngle = 0.45;
  private hudEmitAccum = 0;
  private lastHudSpeed = -999;
  private lastHudHeading = -999;

  private readonly onResizeBound: () => void;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onBlurBound: () => void;
  private readonly onVisibilityBound: () => void;
  private readonly onContextLostBound: (e: Event) => void;
  private readonly onContextRestoredBound: () => void;

  constructor(container: HTMLElement, callbacks: EngineCallbacks, initialPhase: GamePhase = 'title') {
    this.container = container;
    this.callbacks = callbacks;
    this.phase = initialPhase;
    this.isSoftwareGl = detectSoftwareGl();

    // 1. Renderer setup with software-WebGL safeguards & ACES Filmic color pipeline
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'tank-arena-canvas');
    container.appendChild(this.renderer.domElement);

    // 2. Scene, horizon-matched fog, & procedural desert sky dome
    const horizonHex = 0xd7c7a9;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(horizonHex);
    this.scene.fog = new THREE.FogExp2(horizonHex, 0.0054);

    // Procedural Studio Environment Map for metallic gunmetal/armor reflections
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envMap = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envMap;
    pmremGenerator.dispose();

    // Sky gradient dome (backside) so upward camera angles show warm-to-blue desert sky
    this.skyDome = this.createSkyDome();
    this.scene.add(this.skyDome);

    // 3. Camera
    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.25, 420);

    // 4. Balanced 3-point warm/cool outdoor desert lighting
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

    // 5. Battlefield terrain, rocks, craters, bunkers, & player tank
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.env = buildBattlefieldEnvironment(maxAniso);
    this.scene.add(this.env.group);

    this.tankRig = buildPlayerTankRig();
    this.scene.add(this.tankRig.root);

    this.dustPool = new TreadDustPool();
    this.scene.add(this.dustPool.mesh);

    // 6. Initialize tank & camera state
    this.tankState = createInitialTankState(groundHeightAt);
    this.camState = createInitialCameraState(this.tankState);
    this.syncTankAndCameraImmediate();

    // Pre-warm shaders on GPU devices (skipped on software WebGL per skill directive)
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 7. Listeners
    this.onResizeBound = this.handleResize.bind(this);
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onBlurBound = this.clearHeldInputs.bind(this);
    this.onVisibilityBound = () => {
      if (document.hidden) this.clearHeldInputs();
    };
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.callbacks.onContextLostChange?.(true);
    };
    this.onContextRestoredBound = () => {
      this.callbacks.onContextLostChange?.(false);
    };

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    document.addEventListener('visibilitychange', this.onVisibilityBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.emitHud(true);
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
    if (next === 'playing') {
      // Snap or smoothly settle chase camera behind tank
      this.camState = createInitialCameraState(this.tankState);
      this.lastTimestamp = performance.now();
    }
    this.callbacks.onPhaseChange(next);
  }

  public resetTank(): void {
    this.tankState = createInitialTankState(groundHeightAt);
    this.camState = createInitialCameraState(this.tankState);
    this.clearHeldInputs();
    this.syncTankAndCameraImmediate();
    this.emitHud(true);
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

    if (code === 'KeyR' && this.phase === 'playing' && !e.repeat) {
      this.resetTank();
      return;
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
      this.tankState.pitch,
      this.tankState.roll,
      this.tankState.trackDistance,
      this.tankState.angularVelocity,
    );
    this.camera.position.set(this.camState.x, this.camState.y, this.camState.z);
    this.camera.lookAt(this.camState.lookX, this.camState.lookY, this.camState.lookZ);

    // Keep shadow frustum centered near tank
    this.sunLight.position.set(this.tankState.x + 48, 56, this.tankState.z + 36);
    this.sunLight.target.position.set(this.tankState.x, this.tankState.y, this.tankState.z);
    this.sunLight.target.updateMatrixWorld();
  }

  private emitHud(force = false): void {
    const speedKmh = Math.round(Math.abs(this.tankState.forwardSpeed) * 3.6);
    const headingDeg = tankHeadingDegrees(this.tankState.yaw);
    const reverse = this.tankState.forwardSpeed < -0.3;

    if (force || speedKmh !== this.lastHudSpeed || headingDeg !== this.lastHudHeading) {
      this.lastHudSpeed = speedKmh;
      this.lastHudHeading = headingDeg;
      this.callbacks.onHudUpdate({ speedKmh, headingDeg, reverse });
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    if (this.phase === 'title') {
      // Gentle showcase orbit around the parked tank in the arena
      this.titleOrbitAngle += dt * 0.16;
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
      stepTankPhysics(this.tankState, input, this.env.obstacles, groundHeightAt, dt);
      stepChaseCamera(this.camState, this.tankState, groundHeightAt, dt);

      this.dustPool.update(
        dt,
        this.tankState.x,
        this.tankState.y,
        this.tankState.z,
        this.tankState.yaw,
        this.tankState.forwardSpeed,
        this.tankState.angularVelocity,
      );
      this.syncTankAndCameraImmediate();

      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.1) {
        this.hudEmitAccum = 0;
        this.emitHud(false);
      }
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame(false);
  };

  private scheduleNextFrame(initial: boolean): void {
    if (this.disposed) return;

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
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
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
    window.removeEventListener('blur', this.onBlurBound);
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.env.dispose();
    this.tankRig.dispose();
    this.dustPool.dispose();
    this.skyDome.geometry.dispose();
    (this.skyDome.material as THREE.Material).dispose();
    this.envMap.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
