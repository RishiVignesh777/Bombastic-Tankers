import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildBattlefieldEnvironment } from './environment';
import { buildPlayerTankRig } from './tankModel';
import { EnemyTankRig, buildArtilleryRig, buildEnemyTankRig } from './enemyTank';
import { TreadDustPool } from './dustPool';
import { BallisticEffectsPool } from './effectsPool';
import { SmokeScreenPool } from './smokePool';
import { tankSound } from './sound';
import { clampMouseSensitivity, loadGameSettings } from './settings';
import { groundHeightAt, setActiveTerrainConfig } from './terrain';
import {
  MissionId,
  MissionObjectiveState,
  MissionObjectiveType,
  MissionSpec,
  createInitialObjectiveState,
  getMissionById,
  stepMissionObjective,
} from './missions';
import {
  ArmorArc,
  BALLISTICS_PARAMS,
  CAMERA_SHAKE_PARAMS,
  CameraMode,
  ChaseCameraState,
  CoverKind,
  EnemyTankState,
  EnemyUnitType,
  HIT_MARKER_PARAMS,
  ObstacleCollider,
  RADAR_PARAMS,
  RadarBlip,
  ReloadState,
  SMOKE_PARAMS,
  ShellImpact,
  SmokeCloudState,
  SmokeScreenState,
  TANK_PARAMS,
  TankClassId,
  TankState,
  aimAnglesToWorldPoint,
  canDeploySmoke,
  computeCameraShakeOffset,
  computeDirectionalHitMarker,
  computeRadarBlips,
  createAllyTanks,
  createEnemyTanks,
  createInitialCameraState,
  createInitialReloadState,
  createInitialSmokeState,
  createInitialTankState,
  deploySmokeScreen,
  getTankClassSpec,
  isPointInSmoke,
  normalizeAngle,
  spawnArtilleryShell,
  spawnShell,
  stepAllyAI,
  stepChaseCamera,
  stepEnemyAI,
  stepGunnerCamera,
  stepReload,
  stepShells,
  stepSmokeScreen,
  stepTankPhysics,
  stepTurretAim,
  tankHeadingDegrees,
  triggerReload,
} from './physics';

export type GamePhase = 'title' | 'briefing' | 'playing' | 'paused' | 'gameover';
export type GameOutcome = 'victory' | 'defeat' | null;

export interface EnemyHudInfo {
  id: string;
  label: string;
  unitType: EnemyUnitType;
  faction?: 'enemy' | 'ally';
  zone?: 1 | 2 | 3;
  isHvt: boolean;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  aiMode: 'patrol' | 'engage';
  telegraphing: boolean;
  lastHitArc: ArmorArc | null;
  lastHitDamage: number;
  hitCalloutVisible: boolean;
}

export interface TargetScreenProjection {
  id: string;
  visible: boolean;
  xPx: number;
  yPx: number;
  opacity: number;
  zIndex: number;
}

export interface HudTelemetry {
  missionId: MissionId;
  missionCode: string;
  missionName: string;
  objectiveType: MissionObjectiveType;
  objectiveLabel: string;
  objectiveLine: string;
  objectiveCompleted: boolean;
  holdElapsedSec: number;
  holdTargetSec: number;
  playerInZone: boolean;
  hvtLabel: string;
  hvtHp: number;
  hvtMaxHp: number;
  hvtDestroyed: boolean;
  tankClass: TankClassId;
  speedKmh: number;
  headingDeg: number;
  turretHeadingDeg: number;
  reverse: boolean;
  cameraMode: CameraMode;
  reloadReady: boolean;
  reloadRemaining: number;
  smokeActive: boolean;
  smokeReady: boolean;
  smokeActiveRemaining: number;
  smokeCooldownRemaining: number;
  playerConcealed: boolean;
  playerHp: number;
  playerMaxHp: number;
  playerHitArc: ArmorArc | null;
  playerHitDamage: number;
  playerHitIsSplash: boolean;
  playerHitVisible: boolean;
  playerHitFlash: boolean;
  enemiesRemaining: number;
  enemiesTotal: number;
  elapsedSec: number;
  damageTaken: number;
  gameOutcome: GameOutcome;
  enemies: EnemyHudInfo[];
  isGrandBattle: boolean;
  alliesRemaining: number;
  alliesTotal: number;
  allies: EnemyHudInfo[];
  zoneRemaining: [number, number, number];
  zoneTotals: [number, number, number];
  radarRange: number;
  coverCalloutVisible: boolean;
  coverCalloutKind: CoverKind | null;
  coverCalloutHp: number;
  coverCalloutMaxHp: number;
  coverCalloutDestroyed: boolean;
}

export interface RadarSmokeBlip {
  active: boolean;
  nx: number;
  ny: number;
  radiusNorm: number;
  fade: number;
}

export interface RadarHoldZoneBlip {
  active: boolean;
  nx: number;
  ny: number;
  radiusNorm: number;
  playerInZone: boolean;
}

export interface RadarFrameData {
  turretHeadingDeg: number;
  hullRelativeDeg: number;
  blips: readonly RadarBlip[];
  allyBlips: readonly RadarBlip[];
  smokeBlip: RadarSmokeBlip;
  holdZoneBlip: RadarHoldZoneBlip;
}

export interface EngineCallbacks {
  onPhaseChange: (phase: GamePhase) => void;
  onHudUpdate: (telemetry: HudTelemetry) => void;
  onMissionComplete?: (missionId: MissionId) => void;
  onReloadBarFrame?: (progress: number, ready: boolean) => void;
  onSmokeBarFrame?: (progress: number, active: boolean, ready: boolean) => void;
  onTargetsScreenFrame?: (projections: TargetScreenProjection[]) => void;
  onRadarFrame?: (radar: RadarFrameData) => void;
  onHitMarkerFrame?: (opacity: number, angleDeg: number, active: boolean, isKill: boolean) => void;
  onContextLostChange?: (lost: boolean) => void;
}

const _raycaster = new THREE.Raycaster();
const _mouseNdc = new THREE.Vector2(0, 0);
const _aimPoint = new THREE.Vector3();
const _gunnerEye = new THREE.Vector3();
const _gunnerLook = new THREE.Vector3();
const _muzzlePos = new THREE.Vector3();
const _muzzleDir = new THREE.Vector3();
const _shakeFwd = new THREE.Vector3();
const _shakeRight = new THREE.Vector3();
const _shakeUp = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _projVec = new THREE.Vector3();
const _impactsScratch: ShellImpact[] = [];
const _radarScratch: RadarBlip[] = [];
const _allyRadarScratch: RadarBlip[] = [];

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
  enemies: readonly EnemyTankState[],
  out: THREE.Vector3,
): void {
  _raycaster.setFromCamera(ndc, camera);
  const origin = _raycaster.ray.origin;
  const dir = _raycaster.ray.direction;

  // Check live enemy tank bounding spheres first so cursor locks directly onto armor
  let bestTargetT = Infinity;
  for (let i = 0; i < enemies.length; i++) {
    const t = enemies[i];
    if (t.destroyed) continue;
    const cx = t.x;
    const cy = t.y + 1.25;
    const cz = t.z;
    const ocX = origin.x - cx;
    const ocY = origin.y - cy;
    const ocZ = origin.z - cz;
    const b = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
    const r = 2.4;
    const c = ocX * ocX + ocY * ocY + ocZ * ocZ - r * r;
    const disc = b * b - c;
    if (disc >= 0) {
      const hitT = -b - Math.sqrt(disc);
      if (hitT > 4 && hitT < bestTargetT) {
        bestTargetT = hitT;
      }
    }
  }

  const maxDist = Math.min(155, bestTargetT);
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

  if (bestTargetT < 155) {
    out.set(
      origin.x + dir.x * bestTargetT,
      origin.y + dir.y * bestTargetT,
      origin.z + dir.z * bestTargetT,
    );
    return;
  }

  const skyT = 135;
  out.set(
    origin.x + dir.x * skyT,
    origin.y + dir.y * skyT,
    origin.z + dir.z * skyT,
  );
}

/**
 * Three.js battlefield, independent turret aiming, main gun ballistics,
 * AI enemy tanks (patrol, detect, engage, spread fire, reposition), and armor combat.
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
  private env: ReturnType<typeof buildBattlefieldEnvironment>;
  private readonly tankRig: ReturnType<typeof buildPlayerTankRig>;
  private enemyRigs: EnemyTankRig[];
  private allyRigs: EnemyTankRig[];
  private drivingObstacles: ObstacleCollider[];
  private enemyObstaclesScratch: ObstacleCollider[];
  private staticObstacleCount: number;
  private readonly dustPool: TreadDustPool;
  private readonly effectsPool: BallisticEffectsPool;
  private readonly smokePool: SmokeScreenPool;
  private skyDome: THREE.Mesh;

  private phase: GamePhase = 'title';
  private currentMission: MissionSpec;
  private objectiveState: MissionObjectiveState;
  private selectedTankClass: TankClassId = 'medium';
  private cameraMode: CameraMode = 'chase';
  private tankState: TankState;
  private enemyTanks: EnemyTankState[];
  private allyTanks: EnemyTankState[];
  private camState: ChaseCameraState;
  private reloadState: ReloadState;
  private smokeState: SmokeScreenState;
  private readonly smokeCloud: SmokeCloudState;
  private readonly smokeCloudsScratch: [SmokeCloudState];
  private readonly keysPressed = new Set<string>();

  // Cursor aiming state
  private chaseAimActive = false;
  private mouseSensitivity = 1;
  private gunnerTargetYaw = 0;
  private gunnerTargetPitch = 0.03;
  private lastPointerX: number | null = null;
  private lastPointerY: number | null = null;

  // Firing, combat & outcome state
  private recoilOffset = 0;
  private flashIntensity = 0;
  private flashFreshFrame = false;
  private cameraTrauma = 0;
  private shakeSeed = 0;
  private shakeFreshFrame = false;
  private hitMarkerTimer = 0;
  private hitMarkerFreshFrame = false;
  private hitMarkerWorldX = 0;
  private hitMarkerWorldZ = 0;
  private hitMarkerIsKill = false;
  private hitstopTimer = 0;
  private elapsedSec = 0;
  private damageTaken = 0;
  private playerHitIsSplash = false;
  private gameOutcome: GameOutcome = null;
  private pendingOutcome: GameOutcome = null;
  private outcomeDelayTimer = 0;
  private missionCompleteNotified = false;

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
  private lastHudSmokeActive: boolean | null = null;
  private lastHudSmokeReady: boolean | null = null;
  private lastHudSmokeTenths = -1;
  private lastHudPlayerConcealed: boolean | null = null;
  private lastHudPlayerHp = -1;
  private lastHudTankClass: TankClassId | '' = '';
  private lastHudObjectiveSig = '';
  private lastPlayerHitSig = '';
  private lastOutcomeSig = '';
  private lastEnemySig = '';
  private coverCalloutTimer = 0;
  private coverCalloutKind: CoverKind | null = null;
  private coverCalloutHp = 0;
  private coverCalloutMaxHp = 0;
  private coverCalloutDestroyed = false;
  private lastCoverCalloutSig = '';

  private readonly onResizeBound: () => void;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onMouseDownBound: (e: MouseEvent) => void;
  private readonly onContextMenuBound: (e: MouseEvent) => void;
  private readonly onBlurBound: () => void;
  private readonly onVisibilityBound: () => void;
  private readonly onMenuGestureBound: () => void;
  private readonly onContextLostBound: (e: Event) => void;
  private readonly onContextRestoredBound: () => void;

  constructor(
    container: HTMLElement,
    callbacks: EngineCallbacks,
    initialPhase: GamePhase = 'title',
    initialTankClass: TankClassId = 'medium',
    initialMissionId: MissionId = 1,
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.phase = initialPhase;
    this.selectedTankClass = initialTankClass;
    this.currentMission = getMissionById(initialMissionId);
    this.objectiveState = createInitialObjectiveState(this.currentMission);
    setActiveTerrainConfig(
      this.currentMission.craters,
      this.currentMission.ridgelines,
      this.currentMission.playerSpawn.x,
      this.currentMission.playerSpawn.z,
      this.currentMission.playableRadius,
      this.currentMission.terrainSize,
      this.currentMission.terrainSegments,
    );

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

    const pal = this.currentMission.palette;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(pal.horizonHex);
    this.scene.fog = new THREE.FogExp2(pal.horizonHex, pal.fogDensity);

    if (!gl.isContextLost()) {
      const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
      this.envMap = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environment = this.envMap;
      pmremGenerator.dispose();
    } else {
      this.envMap = null;
      this.contextLost = true;
    }

    this.skyDome = this.createSkyDome(pal.horizonHex, pal.skyMid, pal.skyZenith);
    this.scene.add(this.skyDome);

    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.2, 760);

    const hemi = new THREE.HemisphereLight(0xb8cde0, 0x8d7654, 0.9);
    hemi.position.set(0, 60, 0);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(pal.sunColor, pal.sunIntensity);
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
    this.env = buildBattlefieldEnvironment(maxAniso, this.currentMission);
    this.scene.add(this.env.group);
    this.staticObstacleCount = this.env.obstacles.length;

    this.tankRig = buildPlayerTankRig();
    this.scene.add(this.tankRig.root);

    this.enemyTanks = createEnemyTanks(groundHeightAt, this.currentMission.enemies);
    this.enemyRigs = this.enemyTanks.map((enemy, idx) => {
      const tilt = idx % 2 === 0 ? 1 : -1;
      const rig =
        enemy.unitType === 'artillery'
          ? buildArtilleryRig(tilt)
          : buildEnemyTankRig(tilt, Boolean(enemy.isHvt), 'enemy');
      rig.syncFromState(enemy);
      this.scene.add(rig.root);
      return rig;
    });

    this.allyTanks = createAllyTanks(groundHeightAt, this.currentMission.allies ?? []);
    this.allyRigs = this.allyTanks.map((ally, idx) => {
      const tilt = idx % 2 === 0 ? 1 : -1;
      const rig = buildEnemyTankRig(tilt, false, 'ally');
      rig.syncFromState(ally);
      this.scene.add(rig.root);
      return rig;
    });

    this.drivingObstacles = [
      ...this.env.obstacles,
      ...this.enemyTanks.map((e) => ({
        x: e.x,
        z: e.z,
        radius: e.radius,
        height: e.height,
      })),
      ...this.allyTanks.map((a) => ({
        x: a.x,
        z: a.z,
        radius: a.radius,
        height: a.height,
      })),
    ];

    // Pre-allocate scratch collider list for AI tanks (static obstacles + player + all other tanks)
    this.enemyObstaclesScratch = [
      ...this.env.obstacles,
      ...Array.from({ length: this.enemyTanks.length + this.allyTanks.length }, () => ({
        x: 0,
        z: 0,
        radius: 2.5,
        height: 2.4,
      })),
    ];

    this.dustPool = new TreadDustPool();
    this.scene.add(this.dustPool.mesh);

    this.effectsPool = new BallisticEffectsPool();
    this.scene.add(this.effectsPool.group);

    this.smokePool = new SmokeScreenPool();
    this.scene.add(this.smokePool.mesh);

    const initSpec = getTankClassSpec(this.selectedTankClass);
    this.tankState = createInitialTankState(
      groundHeightAt,
      this.selectedTankClass,
      this.currentMission.playerSpawn,
    );
    this.camState = createInitialCameraState(this.tankState);
    this.reloadState = createInitialReloadState(initSpec.reloadDuration);
    this.smokeState = createInitialSmokeState();
    this.smokeCloud = {
      active: false,
      x: 0,
      y: 0,
      z: 0,
      radius: SMOKE_PARAMS.radius,
      age: 0,
      duration: SMOKE_PARAMS.duration,
    };
    this.smokeCloudsScratch = [this.smokeCloud];
    this.syncTankAndCameraImmediate();

    this.onResizeBound = this.handleResize.bind(this);
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onMouseDownBound = this.handleMouseDown.bind(this);
    this.onContextMenuBound = (e: MouseEvent) => e.preventDefault();
    this.onBlurBound = this.clearHeldInputs.bind(this);
    this.onVisibilityBound = () => {
      if (document.hidden) {
        this.clearHeldInputs();
        tankSound.updateEngine(0, 0.05, false);
        tankSound.updateTurretHum(0, false);
        tankSound.stopMenuMusic();
      } else if (this.phase === 'title') {
        tankSound.setMenuMusicActive(true);
      }
    };
    this.onMenuGestureBound = () => {
      if (this.phase === 'title') {
        tankSound.unlockMenuMusic();
      }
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
    window.addEventListener('pointerdown', this.onMenuGestureBound);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDownBound);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenuBound);
    window.addEventListener('blur', this.onBlurBound);
    document.addEventListener('visibilitychange', this.onVisibilityBound);
    const savedSettings = loadGameSettings();
    this.mouseSensitivity = savedSettings.mouseSensitivity;
    tankSound.setMasterVolume(savedSettings.volume);
    tankSound.setMenuMusicActive(this.phase === 'title');
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.emitHud(true);
    this.emitTargetProjections();
    this.emitRadarFrame();
    this.callbacks.onReloadBarFrame?.(1, true);
    this.callbacks.onSmokeBarFrame?.(1, false, true);
    this.lastTimestamp = performance.now();
    this.scheduleNextFrame(true);
  }

  private createSkyDome(
    horizonHex = '#d7c7a9',
    midHex = '#b6c8d2',
    zenithHex = '#7fa0bd',
  ): THREE.Mesh {
    const geo = new THREE.SphereGeometry(520, 24, 14);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const horizon = new THREE.Color(horizonHex);
    const midSky = new THREE.Color(midHex);
    const zenith = new THREE.Color(zenithHex);
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = THREE.MathUtils.clamp(y / 520, 0, 1);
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

  private syncPlayerDrivingObstacles(): void {
    let cursor = this.staticObstacleCount;
    for (let i = 0; i < this.enemyTanks.length; i++) {
      const e = this.enemyTanks[i];
      const slot = this.drivingObstacles[cursor++];
      slot.x = e.x;
      slot.z = e.z;
      slot.radius = e.radius;
      slot.height = e.height;
    }
    for (let i = 0; i < this.allyTanks.length; i++) {
      const a = this.allyTanks[i];
      const slot = this.drivingObstacles[cursor++];
      slot.x = a.x;
      slot.z = a.z;
      slot.radius = a.radius;
      slot.height = a.height;
    }
  }

  private fillEnemyObstaclesScratch(selfIdx: number, isAlly = false): void {
    let cursor = this.staticObstacleCount;
    const playerSlot = this.enemyObstaclesScratch[cursor++];
    playerSlot.x = this.tankState.x;
    playerSlot.z = this.tankState.z;
    playerSlot.radius = TANK_PARAMS.collisionRadius;
    playerSlot.height = this.tankState.height;

    for (let i = 0; i < this.enemyTanks.length; i++) {
      if (!isAlly && i === selfIdx) continue;
      const other = this.enemyTanks[i];
      const slot = this.enemyObstaclesScratch[cursor++];
      slot.x = other.x;
      slot.z = other.z;
      slot.radius = other.radius;
      slot.height = other.height;
    }

    for (let i = 0; i < this.allyTanks.length; i++) {
      if (isAlly && i === selfIdx) continue;
      const other = this.allyTanks[i];
      const slot = this.enemyObstaclesScratch[cursor++];
      slot.x = other.x;
      slot.z = other.z;
      slot.radius = other.radius;
      slot.height = other.height;
    }
  }

  public setPhase(next: GamePhase): void {
    if (this.phase === next) return;
    this.phase = next;
    this.clearHeldInputs();
    this.lastPointerX = null;
    this.lastPointerY = null;
    tankSound.setMenuMusicActive(next === 'title');
    if (next === 'playing') {
      if (this.cameraMode === 'chase') {
        this.camState = createInitialCameraState(this.tankState);
      }
      this.syncTankAndCameraImmediate();
      this.emitTargetProjections();
      this.emitRadarFrame();
      this.lastTimestamp = performance.now();
    } else {
      tankSound.updateEngine(0, 0.05, false);
      tankSound.updateTurretHum(0, false);
    }
    this.callbacks.onPhaseChange(next);
  }

  public getMouseSensitivity(): number {
    return this.mouseSensitivity;
  }

  public setMouseSensitivity(value: number): void {
    this.mouseSensitivity = clampMouseSensitivity(value);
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

  public setTankClass(tankClass: TankClassId): void {
    this.selectedTankClass = tankClass;
    const spec = getTankClassSpec(tankClass);
    this.tankState = createInitialTankState(
      groundHeightAt,
      tankClass,
      this.currentMission.playerSpawn,
    );
    this.reloadState = createInitialReloadState(spec.reloadDuration);
    this.smokeState = createInitialSmokeState();
    this.smokeCloud.active = false;
    this.smokeCloud.age = 0;
    this.smokePool.clear();
    this.camState = createInitialCameraState(this.tankState);
    this.syncTankAndCameraImmediate();
    this.emitHud(true);
    this.callbacks.onReloadBarFrame?.(1, true);
    this.callbacks.onSmokeBarFrame?.(1, false, true);
  }

  public loadMission(missionId: MissionId, targetPhase?: GamePhase): void {
    const nextMission = getMissionById(missionId);
    const sameMission = nextMission.id === this.currentMission.id;
    this.currentMission = nextMission;
    this.objectiveState = createInitialObjectiveState(nextMission);

    if (!sameMission) {
      setActiveTerrainConfig(
        nextMission.craters,
        nextMission.ridgelines,
        nextMission.playerSpawn.x,
        nextMission.playerSpawn.z,
        nextMission.playableRadius,
        nextMission.terrainSize,
        nextMission.terrainSegments,
      );

      // Update atmosphere & lighting palette
      const pal = nextMission.palette;
      this.scene.background = new THREE.Color(pal.horizonHex);
      this.scene.fog = new THREE.FogExp2(pal.horizonHex, pal.fogDensity);
      this.sunLight.color.set(pal.sunColor);
      this.sunLight.intensity = pal.sunIntensity;

      this.scene.remove(this.skyDome);
      this.skyDome.geometry.dispose();
      (this.skyDome.material as THREE.Material).dispose();
      this.skyDome = this.createSkyDome(pal.horizonHex, pal.skyMid, pal.skyZenith);
      this.scene.add(this.skyDome);

      // Rebuild terrain, cover, rocks, scrub, and optional Hold Zone
      this.scene.remove(this.env.group);
      this.env.dispose();
      const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
      this.env = buildBattlefieldEnvironment(maxAniso, nextMission);
      this.scene.add(this.env.group);
      this.staticObstacleCount = this.env.obstacles.length;

      // Rebuild enemy rigs for new mission roster
      for (const rig of this.enemyRigs) {
        this.scene.remove(rig.root);
        rig.dispose();
      }
      this.enemyTanks = createEnemyTanks(groundHeightAt, nextMission.enemies);
      this.enemyRigs = this.enemyTanks.map((enemy, idx) => {
        const tilt = idx % 2 === 0 ? 1 : -1;
        const rig =
          enemy.unitType === 'artillery'
            ? buildArtilleryRig(tilt)
            : buildEnemyTankRig(tilt, Boolean(enemy.isHvt), 'enemy');
        rig.syncFromState(enemy);
        this.scene.add(rig.root);
        return rig;
      });

      // Rebuild allied rigs for new mission roster
      for (const rig of this.allyRigs) {
        this.scene.remove(rig.root);
        rig.dispose();
      }
      this.allyTanks = createAllyTanks(groundHeightAt, nextMission.allies ?? []);
      this.allyRigs = this.allyTanks.map((ally, idx) => {
        const tilt = idx % 2 === 0 ? 1 : -1;
        const rig = buildEnemyTankRig(tilt, false, 'ally');
        rig.syncFromState(ally);
        this.scene.add(rig.root);
        return rig;
      });

      this.drivingObstacles = [
        ...this.env.obstacles,
        ...this.enemyTanks.map((e) => ({
          x: e.x,
          z: e.z,
          radius: e.radius,
          height: e.height,
        })),
        ...this.allyTanks.map((a) => ({
          x: a.x,
          z: a.z,
          radius: a.radius,
          height: a.height,
        })),
      ];
      this.enemyObstaclesScratch = [
        ...this.env.obstacles,
        ...Array.from({ length: this.enemyTanks.length + this.allyTanks.length }, () => ({
          x: 0,
          z: 0,
          radius: 2.5,
          height: 2.4,
        })),
      ];
    }

    this.resetTank(targetPhase);
  }

  public resetTank(targetPhase?: GamePhase): void {
    const spec = getTankClassSpec(this.selectedTankClass);
    this.tankState = createInitialTankState(
      groundHeightAt,
      this.selectedTankClass,
      this.currentMission.playerSpawn,
    );
    this.enemyTanks = createEnemyTanks(groundHeightAt, this.currentMission.enemies);
    for (let i = 0; i < this.enemyTanks.length; i++) {
      this.enemyRigs[i].syncFromState(this.enemyTanks[i]);
    }
    this.allyTanks = createAllyTanks(groundHeightAt, this.currentMission.allies ?? []);
    for (let i = 0; i < this.allyTanks.length; i++) {
      this.allyRigs[i].syncFromState(this.allyTanks[i]);
    }
    this.objectiveState = createInitialObjectiveState(this.currentMission);
    this.env.resetCover();
    this.coverCalloutTimer = 0;
    this.coverCalloutKind = null;
    this.coverCalloutHp = 0;
    this.coverCalloutMaxHp = 0;
    this.coverCalloutDestroyed = false;
    this.syncPlayerDrivingObstacles();
    this.cameraMode = 'chase';
    this.chaseAimActive = false;
    this.gunnerTargetYaw = this.currentMission.playerSpawn.yaw;
    this.gunnerTargetPitch = 0.03;
    this.lastPointerX = null;
    this.lastPointerY = null;
    this.reloadState = createInitialReloadState(spec.reloadDuration);
    this.smokeState = createInitialSmokeState();
    this.smokeCloud.active = false;
    this.smokeCloud.age = 0;
    this.smokePool.clear();
    this.dustPool.clear();
    this.recoilOffset = 0;
    this.flashIntensity = 0;
    this.flashFreshFrame = false;
    this.cameraTrauma = 0;
    this.shakeFreshFrame = false;
    this.hitMarkerTimer = 0;
    this.hitMarkerFreshFrame = false;
    this.hitMarkerIsKill = false;
    this.hitstopTimer = 0;
    this.elapsedSec = 0;
    this.damageTaken = 0;
    this.playerHitIsSplash = false;
    this.gameOutcome = null;
    this.pendingOutcome = null;
    this.outcomeDelayTimer = 0;
    this.missionCompleteNotified = false;
    this.muzzleLight.intensity = 0;
    this.effectsPool.clearAll();
    this.camState = createInitialCameraState(this.tankState);
    this.clearHeldInputs();
    this.syncTankAndCameraImmediate();
    if (targetPhase) {
      this.setPhase(targetPhase);
    } else if (this.phase !== 'title' && this.phase !== 'briefing') {
      this.setPhase('playing');
    }
    this.emitHud(true);
    this.emitTargetProjections();
    this.emitRadarFrame();
    this.callbacks.onReloadBarFrame?.(1, true);
    this.callbacks.onSmokeBarFrame?.(1, false, true);
    this.callbacks.onHitMarkerFrame?.(0, 0, false, false);
  }

  public tryDeploySmoke(): boolean {
    if (this.phase !== 'playing' || this.tankState.destroyed) return false;
    if (
      !deploySmokeScreen(
        this.smokeState,
        this.smokeCloud,
        this.tankState.x,
        this.tankState.y,
        this.tankState.z,
      )
    ) {
      return false;
    }

    this.smokePool.triggerBurst(
      this.smokeCloud.x,
      this.smokeCloud.y,
      this.smokeCloud.z,
      this.tankState.turretWorldYaw,
    );
    tankSound.playSmokeDeploy();
    this.emitHud(true);
    this.emitRadarFrame();
    this.callbacks.onSmokeBarFrame?.(1, true, false);
    return true;
  }

  private tryFireMainGun(): void {
    if (this.phase !== 'playing' || this.tankState.destroyed) return;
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
      'player',
      'player',
      this.tankState.shellDamage,
    );

    this.recoilOffset = 0.48;
    this.flashIntensity = 1.0;
    this.flashFreshFrame = true;
    this.cameraTrauma = Math.min(
      1.0,
      Math.max(this.cameraTrauma, CAMERA_SHAKE_PARAMS.fireTrauma),
    );
    this.shakeFreshFrame = true;
    this.muzzleLight.position.copy(_muzzlePos);
    this.muzzleLight.intensity = 5.0;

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

    tankSound.playCannonFire();
    this.effectsPool.syncVisuals(0, groundHeightAt);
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
      const rawX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const rawY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _mouseNdc.x = THREE.MathUtils.clamp(rawX * this.mouseSensitivity, -1, 1);
      _mouseNdc.y = THREE.MathUtils.clamp(rawY * this.mouseSensitivity, -1, 1);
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

      this.gunnerTargetYaw = normalizeAngle(
        this.gunnerTargetYaw - dx * 0.0022 * this.mouseSensitivity,
      );
      this.gunnerTargetPitch = THREE.MathUtils.clamp(
        this.gunnerTargetPitch - dy * 0.0018 * this.mouseSensitivity,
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
      if (code === 'Enter' || code === 'Space') {
        this.setPhase('playing');
      } else {
        tankSound.unlockMenuMusic();
      }
      return;
    }

    if (this.phase === 'briefing') {
      if (code === 'Enter' || code === 'Space') {
        this.setPhase('playing');
      } else if (code === 'Escape') {
        this.setPhase('title');
      }
      return;
    }

    if (this.phase === 'gameover') {
      if (code === 'KeyR') {
        this.resetTank();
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
      if (code === 'KeyE' || code === 'Space') {
        this.tryDeploySmoke();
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
    if (this.tankState.destroyed) {
      return { throttle: 0, steer: 0 };
    }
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

  private emitTargetProjections(): void {
    if (!this.callbacks.onTargetsScreenFrame) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);

    this.camera.updateMatrixWorld();
    const allProjected = [...this.enemyTanks, ...this.allyTanks];
    const maxHudDist = this.currentMission.isGrandBattle ? 62 : 54;
    const out: TargetScreenProjection[] = allProjected.map((e) => {
      const isAlly = e.faction === 'ally';
      const dist = Math.hypot(e.x - this.tankState.x, e.z - this.tankState.z);
      _projVec.set(e.x, e.y + 3.05, e.z).project(this.camera);
      const inDepth = _projVec.z >= -1 && _projVec.z <= 1;
      const inViewport =
        _projVec.x >= -0.95 &&
        _projVec.x <= 0.95 &&
        _projVec.y >= -0.9 &&
        _projVec.y <= 0.92;
      const withinHudRange = isAlly
        ? dist <= 72
        : dist <= maxHudDist || e.aiMode === 'engage' || e.hitCalloutTimer > 0;
      const visible = inDepth && inViewport && withinHudRange;
      const xPx = (_projVec.x * 0.5 + 0.5) * width;
      const yPx = (-_projVec.y * 0.5 + 0.5) * height;

      let opacity = 1;
      if (!visible) {
        opacity = 0;
      } else if (e.destroyed) {
        opacity = THREE.MathUtils.clamp(e.hitCalloutTimer / 0.65, 0, 1);
      } else if (!isAlly && dist > maxHudDist - 10 && e.aiMode === 'patrol' && e.hitCalloutTimer <= 0) {
        opacity = THREE.MathUtils.clamp(1 - (dist - (maxHudDist - 10)) / 10, 0.2, 1);
      }
      return {
        id: e.id,
        visible: visible && opacity > 0.02,
        xPx,
        yPx,
        opacity,
        zIndex: Math.max(1, 300 - Math.round(dist)),
      };
    });

    this.callbacks.onTargetsScreenFrame(out);
  }

  private emitRadarFrame(): void {
    if (!this.callbacks.onRadarFrame) return;
    const radarRange = this.currentMission.radarRange ?? RADAR_PARAMS.maxRange;
    computeRadarBlips(
      this.tankState.x,
      this.tankState.z,
      this.tankState.turretWorldYaw,
      this.enemyTanks,
      radarRange,
      _radarScratch,
    );
    computeRadarBlips(
      this.tankState.x,
      this.tankState.z,
      this.tankState.turretWorldYaw,
      this.allyTanks,
      radarRange,
      _allyRadarScratch,
    );
    const turretHeadingDeg =
      ((-this.tankState.turretWorldYaw * 180) / Math.PI + 360) % 360;
    const hullRelativeDeg =
      ((this.tankState.turretWorldYaw - this.tankState.yaw) * 180) / Math.PI;

    const sinY = Math.sin(this.tankState.turretWorldYaw);
    const cosY = Math.cos(this.tankState.turretWorldYaw);
    const fwdX = -sinY;
    const fwdZ = -cosY;
    const rightX = cosY;
    const rightZ = -sinY;

    let smokeNx = 0;
    let smokeNy = 0;
    let smokeFade = 0;
    if (this.smokeCloud.active) {
      const dx = this.smokeCloud.x - this.tankState.x;
      const dz = this.smokeCloud.z - this.tankState.z;
      const localRight = dx * rightX + dz * rightZ;
      const localFwd = dx * fwdX + dz * fwdZ;
      smokeNx = localRight / radarRange;
      smokeNy = -localFwd / radarRange;
      const lifeNorm = this.smokeCloud.age / Math.max(0.1, this.smokeCloud.duration);
      smokeFade = lifeNorm > 0.75 ? Math.max(0, 1 - (lifeNorm - 0.75) / 0.25) : 1;
    }

    let hzNx = 0;
    let hzNy = 0;
    let hzRadiusNorm = 0;
    const hz = this.currentMission.holdZone;
    if (hz) {
      const dx = hz.x - this.tankState.x;
      const dz = hz.z - this.tankState.z;
      const localRight = dx * rightX + dz * rightZ;
      const localFwd = dx * fwdX + dz * fwdZ;
      const dist = Math.hypot(localRight, localFwd);
      const scale = dist > radarRange ? 1 / dist : 1 / radarRange;
      hzNx = localRight * scale;
      hzNy = -localFwd * scale;
      hzRadiusNorm = hz.radius / radarRange;
    }

    this.callbacks.onRadarFrame({
      turretHeadingDeg,
      hullRelativeDeg,
      blips: _radarScratch,
      allyBlips: _allyRadarScratch,
      smokeBlip: {
        active: this.smokeCloud.active,
        nx: smokeNx,
        ny: smokeNy,
        radiusNorm: this.smokeCloud.radius / radarRange,
        fade: smokeFade,
      },
      holdZoneBlip: {
        active: Boolean(hz),
        nx: hzNx,
        ny: hzNy,
        radiusNorm: hzRadiusNorm,
        playerInZone: this.objectiveState.playerInZone,
      },
    });
  }

  private emitHud(force = false): void {
    const speedKmh = Math.round(Math.abs(this.tankState.forwardSpeed) * 3.6);
    const headingDeg = tankHeadingDegrees(this.tankState.yaw);
    const turretHeadingDeg = tankHeadingDegrees(this.tankState.turretWorldYaw);
    const reverse = this.tankState.forwardSpeed < -0.3;
    const reloadReady = this.reloadState.remaining <= 0.0001;
    const reloadTenths = Math.ceil(this.reloadState.remaining * 10);
    const smokeActive = this.smokeState.activeRemaining > 0.0001;
    const smokeReady = canDeploySmoke(this.smokeState);
    const smokeTimerSec = smokeActive
      ? this.smokeState.activeRemaining
      : this.smokeState.cooldownRemaining;
    const smokeTenths = Math.ceil(smokeTimerSec * 10);
    const playerConcealed = isPointInSmoke(
      this.tankState.x,
      this.tankState.z,
      this.smokeCloudsScratch,
    );
    const playerHp = Math.round(this.tankState.hp);
    const playerMaxHp = Math.round(this.tankState.maxHp);
    const playerHitVisible = this.tankState.hitCalloutTimer > 0;
    const playerHitFlash = this.tankState.hitFlashTimer > 0;
    const playerHitSig = `${this.tankState.lastHitArc ?? ''}:${this.tankState.lastHitDamage}:${this.playerHitIsSplash ? 1 : 0}:${playerHitVisible ? 1 : 0}:${playerHitFlash ? 1 : 0}`;
    const coverCalloutVisible = this.coverCalloutTimer > 0 && this.coverCalloutKind !== null;
    const coverCalloutSig = `${coverCalloutVisible ? 1 : 0}:${this.coverCalloutKind ?? ''}:${this.coverCalloutHp}:${this.coverCalloutMaxHp}:${this.coverCalloutDestroyed ? 1 : 0}`;
    const outcomeSig = `${this.gameOutcome ?? ''}:${Math.floor(this.elapsedSec)}`;
    const holdTenths = Math.floor(this.objectiveState.holdElapsedSec * 10);
    const objectiveSig = `${this.currentMission.id}:${holdTenths}:${this.objectiveState.playerInZone ? 1 : 0}:${this.objectiveState.hvtHp}:${this.objectiveState.hvtDestroyed ? 1 : 0}:${this.objectiveState.completed ? 1 : 0}`;

    let enemiesRemaining = 0;
    const zoneRemaining: [number, number, number] = [0, 0, 0];
    const zoneTotals: [number, number, number] = [0, 0, 0];
    let enemySig = '';
    for (let i = 0; i < this.enemyTanks.length; i++) {
      const e = this.enemyTanks[i];
      if (!e.destroyed) enemiesRemaining++;
      if (e.zone === 1 || e.zone === 2 || e.zone === 3) {
        zoneTotals[e.zone - 1]++;
        if (!e.destroyed) zoneRemaining[e.zone - 1]++;
      }
      const calloutVis = e.hitCalloutTimer > 0 ? 1 : 0;
      const tele = e.telegraphTimer > 0 && !e.destroyed ? 1 : 0;
      enemySig += `${e.id}:${e.hp}:${e.destroyed ? 1 : 0}:${e.aiMode}:${tele}:${e.lastHitArc ?? ''}:${e.lastHitDamage}:${calloutVis}|`;
    }
    let alliesRemaining = 0;
    for (let i = 0; i < this.allyTanks.length; i++) {
      const a = this.allyTanks[i];
      if (!a.destroyed) alliesRemaining++;
      const calloutVis = a.hitCalloutTimer > 0 ? 1 : 0;
      enemySig += `A:${a.id}:${a.hp}:${a.destroyed ? 1 : 0}:${a.aiMode}:${calloutVis}|`;
    }

    if (
      force ||
      this.tankState.tankClass !== this.lastHudTankClass ||
      speedKmh !== this.lastHudSpeed ||
      headingDeg !== this.lastHudHeading ||
      turretHeadingDeg !== this.lastHudTurretHeading ||
      this.cameraMode !== this.lastHudCameraMode ||
      reloadReady !== this.lastHudReloadReady ||
      reloadTenths !== this.lastHudReloadTenths ||
      smokeActive !== this.lastHudSmokeActive ||
      smokeReady !== this.lastHudSmokeReady ||
      smokeTenths !== this.lastHudSmokeTenths ||
      playerConcealed !== this.lastHudPlayerConcealed ||
      playerHp !== this.lastHudPlayerHp ||
      objectiveSig !== this.lastHudObjectiveSig ||
      playerHitSig !== this.lastPlayerHitSig ||
      coverCalloutSig !== this.lastCoverCalloutSig ||
      outcomeSig !== this.lastOutcomeSig ||
      enemySig !== this.lastEnemySig
    ) {
      this.lastHudTankClass = this.tankState.tankClass;
      this.lastHudSpeed = speedKmh;
      this.lastHudHeading = headingDeg;
      this.lastHudTurretHeading = turretHeadingDeg;
      this.lastHudCameraMode = this.cameraMode;
      this.lastHudReloadReady = reloadReady;
      this.lastHudReloadTenths = reloadTenths;
      this.lastHudSmokeActive = smokeActive;
      this.lastHudSmokeReady = smokeReady;
      this.lastHudSmokeTenths = smokeTenths;
      this.lastHudPlayerConcealed = playerConcealed;
      this.lastHudPlayerHp = playerHp;
      this.lastHudObjectiveSig = objectiveSig;
      this.lastPlayerHitSig = playerHitSig;
      this.lastCoverCalloutSig = coverCalloutSig;
      this.lastOutcomeSig = outcomeSig;
      this.lastEnemySig = enemySig;

      const enemies: EnemyHudInfo[] = this.enemyTanks.map((e) => ({
        id: e.id,
        label: e.label,
        unitType: e.unitType,
        faction: 'enemy',
        zone: e.zone,
        isHvt: Boolean(e.isHvt),
        hp: e.hp,
        maxHp: e.maxHp,
        destroyed: e.destroyed,
        aiMode: e.aiMode,
        telegraphing: e.telegraphTimer > 0 && !e.destroyed,
        lastHitArc: e.lastHitArc,
        lastHitDamage: e.lastHitDamage,
        hitCalloutVisible: e.hitCalloutTimer > 0,
      }));
      const allies: EnemyHudInfo[] = this.allyTanks.map((a) => ({
        id: a.id,
        label: a.label,
        unitType: a.unitType,
        faction: 'ally',
        isHvt: false,
        hp: a.hp,
        maxHp: a.maxHp,
        destroyed: a.destroyed,
        aiMode: a.aiMode,
        telegraphing: false,
        lastHitArc: a.lastHitArc,
        lastHitDamage: a.lastHitDamage,
        hitCalloutVisible: a.hitCalloutTimer > 0,
      }));

      this.callbacks.onHudUpdate({
        missionId: this.currentMission.id,
        missionCode: this.currentMission.code,
        missionName: this.currentMission.name,
        objectiveType: this.currentMission.objectiveType,
        objectiveLabel: this.currentMission.objectiveLabel,
        objectiveLine: this.currentMission.objectiveLine,
        objectiveCompleted: this.objectiveState.completed,
        holdElapsedSec: this.objectiveState.holdElapsedSec,
        holdTargetSec: this.objectiveState.holdTargetSec,
        playerInZone: this.objectiveState.playerInZone,
        hvtLabel: this.objectiveState.hvtLabel,
        hvtHp: this.objectiveState.hvtHp,
        hvtMaxHp: this.objectiveState.hvtMaxHp,
        hvtDestroyed: this.objectiveState.hvtDestroyed,
        tankClass: this.tankState.tankClass,
        speedKmh,
        headingDeg,
        turretHeadingDeg,
        reverse,
        cameraMode: this.cameraMode,
        reloadReady,
        reloadRemaining: reloadTenths / 10,
        smokeActive,
        smokeReady,
        smokeActiveRemaining: Math.ceil(this.smokeState.activeRemaining * 10) / 10,
        smokeCooldownRemaining: Math.ceil(this.smokeState.cooldownRemaining * 10) / 10,
        playerConcealed,
        playerHp,
        playerMaxHp,
        playerHitArc: this.tankState.lastHitArc,
        playerHitDamage: this.tankState.lastHitDamage,
        playerHitIsSplash: this.playerHitIsSplash,
        playerHitVisible,
        playerHitFlash,
        enemiesRemaining,
        enemiesTotal: this.enemyTanks.length,
        elapsedSec: this.elapsedSec,
        damageTaken: this.damageTaken,
        gameOutcome: this.gameOutcome,
        enemies,
        isGrandBattle: Boolean(this.currentMission.isGrandBattle),
        alliesRemaining,
        alliesTotal: this.allyTanks.length,
        allies,
        zoneRemaining,
        zoneTotals,
        radarRange: this.currentMission.radarRange ?? RADAR_PARAMS.maxRange,
        coverCalloutVisible,
        coverCalloutKind: this.coverCalloutKind,
        coverCalloutHp: this.coverCalloutHp,
        coverCalloutMaxHp: this.coverCalloutMaxHp,
        coverCalloutDestroyed: this.coverCalloutDestroyed,
      });
    }
  }

  private emitHitMarkerFrame(): void {
    const marker = computeDirectionalHitMarker(
      this.tankState.x,
      this.tankState.z,
      this.camState.lookX - this.camState.x,
      this.camState.lookZ - this.camState.z,
      this.hitMarkerWorldX,
      this.hitMarkerWorldZ,
      this.hitMarkerTimer,
      HIT_MARKER_PARAMS.durationSec,
    );
    this.callbacks.onHitMarkerFrame?.(
      marker.opacity,
      marker.angleDeg,
      marker.active,
      this.hitMarkerIsKill,
    );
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

    if (this.phase === 'title' || this.phase === 'briefing') {
      this.titleOrbitAngle += frameDt * 0.14;
      const dist = this.phase === 'briefing' ? 14.5 : 12.2;
      const cx = this.tankState.x + Math.sin(this.titleOrbitAngle) * dist;
      const cz = this.tankState.z + Math.cos(this.titleOrbitAngle) * dist;
      const cy = Math.max(
        this.tankState.y + (this.phase === 'briefing' ? 5.8 : 4.4),
        groundHeightAt(cx, cz) + 2.0,
      );
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(this.tankState.x, this.tankState.y + 1.4, this.tankState.z - 2.5);
    } else if (this.phase === 'playing') {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - frameDt);
        this.emitHitMarkerFrame();
      } else {
        if (this.pendingOutcome === null) {
          this.elapsedSec += frameDt;
        }
        const input = this.readControls();
        tankSound.updateEngine(input.throttle, frameDt, !this.tankState.destroyed);
        const subSlices = Math.max(1, Math.ceil(frameDt / 0.045));
        const sliceDt = frameDt / subSlices;

        let combatStateChanged = false;
        const classSpec = getTankClassSpec(this.tankState.tankClass);
        const prevTurretYaw = this.tankState.turretWorldYaw;
        for (let s = 0; s < subSlices; s++) {
          this.syncPlayerDrivingObstacles();
          stepTankPhysics(
            this.tankState,
            input,
            this.drivingObstacles,
            groundHeightAt,
            sliceDt,
            classSpec.maxForwardSpeed,
            classSpec,
          );

          if (!this.tankState.destroyed) {
            if (this.cameraMode === 'chase') {
              if (this.chaseAimActive) {
                raymarchCursorToWorld(
                  this.camera,
                  _mouseNdc,
                  this.enemyTanks,
                  _aimPoint,
                );
                const aimDist = Math.hypot(
                  _aimPoint.x - this.tankState.x,
                  _aimPoint.z - this.tankState.z,
                );
                const flightT = aimDist / BALLISTICS_PARAMS.muzzleSpeed;
                const gravComp = 0.5 * BALLISTICS_PARAMS.gravity * flightT * flightT;
                const desired = aimAnglesToWorldPoint(
                  this.tankState,
                  _aimPoint.x,
                  _aimPoint.y + gravComp,
                  _aimPoint.z,
                );
                stepTurretAim(
                  this.tankState,
                  desired.yaw,
                  desired.pitch,
                  sliceDt,
                  classSpec.turretTraverseSpeed,
                );
              }
            } else {
              stepTurretAim(
                this.tankState,
                this.gunnerTargetYaw,
                this.gunnerTargetPitch,
                sliceDt,
                classSpec.turretTraverseSpeed,
              );
            }
          }

          // Step smoke screen state prior to enemy AI spotting checks
          const smokeStep = stepSmokeScreen(this.smokeState, this.smokeCloud, sliceDt);

          // Step AI enemy units (patrol, detect, engage, reposition, artillery barrage)
          for (let eIdx = 0; eIdx < this.enemyTanks.length; eIdx++) {
            const enemy = this.enemyTanks[eIdx];
            if (enemy.destroyed) continue;
            const prevMode = enemy.aiMode;
            this.fillEnemyObstaclesScratch(eIdx, false);
            const aiRes = stepEnemyAI(
              enemy,
              this.tankState,
              this.enemyObstaclesScratch,
              groundHeightAt,
              sliceDt,
              Math.random,
              this.smokeCloudsScratch,
              this.allyTanks,
            );
            if (enemy.aiMode !== prevMode || aiRes.telegraphStarted) {
              combatStateChanged = true;
            }
            if (smokeStep.active && enemy.telegraphTimer === 0) {
              // Ensure HUD clears any prior lock label promptly when smoked
              combatStateChanged = true;
            }
            if (aiRes.shouldFire) {
              this.enemyRigs[eIdx].syncFromState(enemy);
              this.enemyRigs[eIdx].getMuzzlePose(_muzzlePos, _muzzleDir);
              const distToEnemy = Math.hypot(
                enemy.x - this.tankState.x,
                enemy.z - this.tankState.z,
              );
              if (aiRes.fireKind === 'artillery') {
                spawnArtilleryShell(
                  this.effectsPool.shells,
                  _muzzlePos.x,
                  _muzzlePos.y,
                  _muzzlePos.z,
                  aiRes.targetX,
                  aiRes.targetY,
                  aiRes.targetZ,
                  enemy.id,
                  enemy.shellDamage,
                );
                enemy.recoilOffset = 0.58;
                enemy.flashIntensity = 1.0;
                tankSound.playArtilleryFire(distToEnemy);
              } else {
                const cosP = Math.cos(aiRes.firePitch);
                const dirX = -Math.sin(aiRes.fireYaw) * cosP;
                const dirY = Math.sin(aiRes.firePitch);
                const dirZ = -Math.cos(aiRes.fireYaw) * cosP;

                spawnShell(
                  this.effectsPool.shells,
                  _muzzlePos.x,
                  _muzzlePos.y,
                  _muzzlePos.z,
                  dirX,
                  dirY,
                  dirZ,
                  BALLISTICS_PARAMS.muzzleSpeed,
                  'enemy',
                  enemy.id,
                  enemy.shellDamage,
                );
                enemy.recoilOffset = 0.45;
                enemy.flashIntensity = 1.0;
                tankSound.playEnemyFire(distToEnemy);
              }
              combatStateChanged = true;
            }
          }

          // Step AI allied tanks (follow player loosely, engage enemies in range)
          for (let aIdx = 0; aIdx < this.allyTanks.length; aIdx++) {
            const ally = this.allyTanks[aIdx];
            if (ally.destroyed) continue;
            this.fillEnemyObstaclesScratch(aIdx, true);
            const aiRes = stepAllyAI(
              ally,
              this.tankState,
              this.enemyTanks,
              this.enemyObstaclesScratch,
              groundHeightAt,
              sliceDt,
              Math.random,
              this.smokeCloudsScratch,
            );
            if (aiRes.shouldFire) {
              this.allyRigs[aIdx].syncFromState(ally);
              this.allyRigs[aIdx].getMuzzlePose(_muzzlePos, _muzzleDir);
              const distToAlly = Math.hypot(
                ally.x - this.tankState.x,
                ally.z - this.tankState.z,
              );
              const cosP = Math.cos(aiRes.firePitch);
              const dirX = -Math.sin(aiRes.fireYaw) * cosP;
              const dirY = Math.sin(aiRes.firePitch);
              const dirZ = -Math.cos(aiRes.fireYaw) * cosP;
              spawnShell(
                this.effectsPool.shells,
                _muzzlePos.x,
                _muzzlePos.y,
                _muzzlePos.z,
                dirX,
                dirY,
                dirZ,
                BALLISTICS_PARAMS.muzzleSpeed,
                'ally',
                ally.id,
                ally.shellDamage,
              );
              ally.recoilOffset = 0.42;
              ally.flashIntensity = 1.0;
              tankSound.playEnemyFire(distToAlly * 1.15);
            }
          }

          // Step airborne shells against enemy tanks, player tank, allied tanks, obstacles, and terrain
          const impacts = stepShells(
            this.effectsPool.shells,
            this.env.obstacles,
            groundHeightAt,
            sliceDt,
            _impactsScratch,
            this.enemyTanks,
            this.tankState,
            this.allyTanks,
          );
          for (let i = 0; i < impacts.length; i++) {
            const impact = impacts[i];
            if (!impact.isSplash) {
              this.effectsPool.spawnImpactBurst(impact);
            }
            if (impact.hitType === 'enemy' && impact.hitArc) {
              combatStateChanged = true;
              if (impact.sourceOwner === 'player') {
                this.hitMarkerTimer = HIT_MARKER_PARAMS.durationSec;
                this.hitMarkerFreshFrame = true;
                this.hitMarkerWorldX = impact.x;
                this.hitMarkerWorldZ = impact.z;
                this.hitMarkerIsKill = Boolean(impact.justDestroyed);
              }
              this.cameraTrauma = Math.min(
                1.0,
                this.cameraTrauma + (impact.hitArc === 'rear' ? 0.34 : 0.2),
              );
              if (impact.justDestroyed && impact.targetId) {
                const hitEnemy = this.enemyTanks.find(
                  (t) => t.id === impact.targetId,
                );
                if (hitEnemy) {
                  hitEnemy.hitCalloutTimer = 2.4;
                  this.effectsPool.spawnTankExplosion(
                    hitEnemy.x,
                    hitEnemy.y,
                    hitEnemy.z,
                  );
                }
                tankSound.playTargetDestroy(
                  Math.min(1, 52 / Math.max(24, Math.hypot(impact.x - this.tankState.x, impact.z - this.tankState.z))),
                );
                this.hitstopTimer = 0.04;
                this.cameraTrauma = Math.min(1.0, this.cameraTrauma + 0.55);
              } else {
                tankSound.playTargetHit(
                  impact.hitArc,
                  Math.min(1, 52 / Math.max(24, Math.hypot(impact.x - this.tankState.x, impact.z - this.tankState.z))),
                );
              }
            } else if (impact.hitType === 'ally' && impact.hitArc) {
              combatStateChanged = true;
              if (impact.justDestroyed && impact.targetId) {
                const hitAlly = this.allyTanks.find(
                  (t) => t.id === impact.targetId,
                );
                if (hitAlly) {
                  hitAlly.hitCalloutTimer = 2.4;
                  this.effectsPool.spawnTankExplosion(
                    hitAlly.x,
                    hitAlly.y,
                    hitAlly.z,
                  );
                }
                tankSound.playTargetDestroy(
                  Math.min(1, 52 / Math.max(24, Math.hypot(impact.x - this.tankState.x, impact.z - this.tankState.z))),
                );
              } else {
                tankSound.playTargetHit(
                  impact.hitArc,
                  Math.min(1, 52 / Math.max(24, Math.hypot(impact.x - this.tankState.x, impact.z - this.tankState.z))),
                );
              }
            } else if (impact.hitType === 'player' && impact.hitArc) {
              combatStateChanged = true;
              this.playerHitIsSplash = Boolean(impact.isSplash);
              this.damageTaken += impact.damage ?? 0;
              tankSound.playPlayerHit(impact.hitArc);
              this.cameraTrauma = Math.min(
                1.0,
                Math.max(
                  this.cameraTrauma,
                  impact.hitArc === 'rear'
                    ? CAMERA_SHAKE_PARAMS.hitRearTrauma
                    : CAMERA_SHAKE_PARAMS.hitFrontSideTrauma,
                ),
              );
              this.shakeFreshFrame = true;
              if (impact.justDestroyed) {
                this.effectsPool.spawnTankExplosion(
                  this.tankState.x,
                  this.tankState.y,
                  this.tankState.z,
                );
                tankSound.playTargetDestroy(1);
                this.hitstopTimer = 0.05;
              } else {
                tankSound.playTargetHit(impact.hitArc, 1);
              }
            } else if (impact.hitType === 'obstacle' && impact.coverId) {
              this.env.onCoverImpact(
                impact.coverId,
                impact.coverHp ?? 0,
                impact.coverMaxHp ?? 0,
                Boolean(impact.coverDestroyed),
              );
              const distToPlayer = Math.hypot(
                impact.x - this.tankState.x,
                impact.z - this.tankState.z,
              );
              if (impact.coverDestroyed) {
                this.effectsPool.spawnDestroyBurst(impact.x, impact.y, impact.z);
                tankSound.playTargetDestroy(
                  Math.min(0.92, 46 / Math.max(22, distToPlayer)),
                );
                if (distToPlayer < 95) {
                  this.cameraTrauma = Math.min(1.0, this.cameraTrauma + 0.24);
                }
              } else if (!impact.isSplash && distToPlayer < 75) {
                tankSound.playCoverHit(false);
              }
              if (distToPlayer < 85 && impact.coverKind) {
                combatStateChanged = true;
                this.coverCalloutKind = impact.coverKind;
                this.coverCalloutHp = impact.coverHp ?? 0;
                this.coverCalloutMaxHp = impact.coverMaxHp ?? 0;
                this.coverCalloutDestroyed = Boolean(impact.coverDestroyed);
                this.coverCalloutTimer = impact.coverDestroyed ? 2.1 : 1.75;
              }
            }
          }
        }

        const turretAngSpeed =
          frameDt > 0
            ? Math.abs(normalizeAngle(this.tankState.turretWorldYaw - prevTurretYaw)) / frameDt
            : 0;
        tankSound.updateTurretHum(turretAngSpeed, !this.tankState.destroyed);

        // Update player hit flash & callout timers
        if (this.tankState.hitFlashTimer > 0) {
          this.tankState.hitFlashTimer = Math.max(0, this.tankState.hitFlashTimer - frameDt);
        }
        if (this.tankState.hitCalloutTimer > 0) {
          this.tankState.hitCalloutTimer = Math.max(0, this.tankState.hitCalloutTimer - frameDt);
        }
        if (this.coverCalloutTimer > 0) {
          this.coverCalloutTimer = Math.max(0, this.coverCalloutTimer - frameDt);
        }
        this.env.updateCover(frameDt);

        // Update enemy hit flashes, recoil, muzzle flash, callout decay & KO animation
        for (let i = 0; i < this.enemyTanks.length; i++) {
          const e = this.enemyTanks[i];
          if (e.hitFlashTimer > 0) {
            e.hitFlashTimer = Math.max(0, e.hitFlashTimer - frameDt);
          }
          if (e.hitCalloutTimer > 0) {
            e.hitCalloutTimer = Math.max(0, e.hitCalloutTimer - frameDt);
          }
          if (e.recoilOffset > 0.001) {
            e.recoilOffset *= Math.exp(-7.5 * frameDt);
          } else {
            e.recoilOffset = 0;
          }
          if (e.flashIntensity > 0.01) {
            e.flashIntensity = Math.max(0, e.flashIntensity - frameDt * 11.5);
          } else {
            e.flashIntensity = 0;
          }
          if (e.destroyed && e.koProgress < 1) {
            e.koProgress = Math.min(1, e.koProgress + frameDt / 0.45);
          }
          this.enemyRigs[i].syncFromState(e);
        }

        // Update allied tank hit flashes, recoil, muzzle flash, callout decay & KO animation
        for (let i = 0; i < this.allyTanks.length; i++) {
          const a = this.allyTanks[i];
          if (a.hitFlashTimer > 0) {
            a.hitFlashTimer = Math.max(0, a.hitFlashTimer - frameDt);
          }
          if (a.hitCalloutTimer > 0) {
            a.hitCalloutTimer = Math.max(0, a.hitCalloutTimer - frameDt);
          }
          if (a.recoilOffset > 0.001) {
            a.recoilOffset *= Math.exp(-7.5 * frameDt);
          } else {
            a.recoilOffset = 0;
          }
          if (a.flashIntensity > 0.01) {
            a.flashIntensity = Math.max(0, a.flashIntensity - frameDt * 11.5);
          } else {
            a.flashIntensity = 0;
          }
          if (a.destroyed && a.koProgress < 1) {
            a.koProgress = Math.min(1, a.koProgress + frameDt / 0.45);
          }
          this.allyRigs[i].syncFromState(a);
        }

        // Step active campaign mission objective (destroy_all, hold_position, eliminate_hvt)
        const prevInZone = this.objectiveState.playerInZone;
        stepMissionObjective(
          this.objectiveState,
          this.currentMission,
          this.tankState,
          this.enemyTanks,
          frameDt,
        );
        if (this.objectiveState.playerInZone !== prevInZone) {
          combatStateChanged = true;
        }
        if (this.env.updateHoldZone && this.currentMission.holdZone) {
          this.env.updateHoldZone(
            this.elapsedSec,
            this.objectiveState.playerInZone,
            this.objectiveState.holdElapsedSec / Math.max(1, this.objectiveState.holdTargetSec),
          );
        }

        // Check victory / defeat transition with a brief impact beat
        if (this.pendingOutcome === null) {
          if (this.tankState.destroyed) {
            this.pendingOutcome = 'defeat';
            this.outcomeDelayTimer = 0.68;
          } else if (this.objectiveState.completed) {
            this.pendingOutcome = 'victory';
            this.outcomeDelayTimer = 0.68;
          }
        } else {
          this.outcomeDelayTimer = Math.max(0, this.outcomeDelayTimer - frameDt);
          if (this.outcomeDelayTimer === 0) {
            this.gameOutcome = this.pendingOutcome;
            if (this.gameOutcome === 'victory') {
              if (!this.missionCompleteNotified) {
                this.missionCompleteNotified = true;
                this.callbacks.onMissionComplete?.(this.currentMission.id);
              }
              tankSound.playVictoryFanfare();
            } else {
              tankSound.playDefeatSting();
            }
            this.emitHud(true);
            this.setPhase('gameover');
          }
        }

        // Decay player firing recoil, muzzle flash, and camera trauma
        if (this.recoilOffset > 0.001) {
          this.recoilOffset *= Math.exp(-7.5 * frameDt);
        } else {
          this.recoilOffset = 0;
        }

        if (this.flashFreshFrame) {
          this.flashFreshFrame = false;
          this.muzzleLight.intensity = this.flashIntensity * 5.0;
        } else if (this.flashIntensity > 0.01) {
          this.flashIntensity = Math.max(0, this.flashIntensity - frameDt * 6.5);
          this.muzzleLight.intensity = this.flashIntensity * 5.0;
        } else {
          this.flashIntensity = 0;
          this.muzzleLight.intensity = 0;
        }

        if (this.shakeFreshFrame) {
          this.shakeFreshFrame = false;
        } else if (this.cameraTrauma > 0) {
          this.cameraTrauma = Math.max(
            0,
            this.cameraTrauma - frameDt * CAMERA_SHAKE_PARAMS.decayPerSec,
          );
        }

        if (this.hitMarkerFreshFrame) {
          this.hitMarkerFreshFrame = false;
        } else if (this.hitMarkerTimer > 0) {
          this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - frameDt);
        }

        // Step reload timer in real wall-clock time
        let reloadJustFinished = false;
        let reloadProgress = 1;
        let reloadReady = true;
        for (let s = 0; s < subSlices; s++) {
          const reloadRes = stepReload(this.reloadState, sliceDt);
          if (reloadRes.justFinished) reloadJustFinished = true;
          reloadProgress = reloadRes.progress;
          reloadReady = reloadRes.ready;
        }
        if (reloadJustFinished && !this.tankState.destroyed) {
          tankSound.playReloadReady();
        }
        this.callbacks.onReloadBarFrame?.(reloadProgress, reloadReady);

        const smokeActive = this.smokeState.activeRemaining > 0.0001;
        const smokeReady = canDeploySmoke(this.smokeState);
        const smokeProgress = smokeActive
          ? this.smokeState.activeRemaining / Math.max(0.1, this.smokeState.duration)
          : smokeReady
            ? 1
            : 1 - this.smokeState.cooldownRemaining / Math.max(0.1, this.smokeState.cooldown);
        this.callbacks.onSmokeBarFrame?.(
          THREE.MathUtils.clamp(smokeProgress, 0, 1),
          smokeActive,
          smokeReady,
        );

        this.effectsPool.syncVisuals(frameDt, groundHeightAt);
        this.smokePool.update(frameDt, this.smokeCloud, groundHeightAt);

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

        const moveSpec = getTankClassSpec(this.tankState.tankClass);
        this.dustPool.update(
          frameDt,
          this.tankState.x,
          this.tankState.y,
          this.tankState.z,
          this.tankState.yaw,
          this.tankState.destroyed ? 0 : this.tankState.forwardSpeed,
          this.tankState.destroyed ? 0 : this.tankState.angularVelocity,
          moveSpec.maxForwardSpeed,
        );

        if (Math.abs(this.camera.fov - this.camState.fov) > 0.05) {
          this.camera.fov = this.camState.fov;
          this.camera.updateProjectionMatrix();
        }

        // Apply brief, subtle camera-local shake without disturbing aim state
        let shakeWorldX = 0;
        let shakeWorldY = 0;
        let shakeWorldZ = 0;
        let lookScale = 0;
        if (this.cameraTrauma > 0.001) {
          this.shakeSeed += dt * 44;
          const offset = computeCameraShakeOffset(
            this.cameraTrauma,
            this.shakeSeed,
            this.cameraMode,
          );
          _shakeFwd
            .set(
              this.camState.lookX - this.camState.x,
              this.camState.lookY - this.camState.y,
              this.camState.lookZ - this.camState.z,
            )
            .normalize();
          _shakeRight.crossVectors(_shakeFwd, _worldUp);
          if (_shakeRight.lengthSq() < 0.0001) {
            _shakeRight.set(1, 0, 0);
          } else {
            _shakeRight.normalize();
          }
          _shakeUp.crossVectors(_shakeRight, _shakeFwd).normalize();

          shakeWorldX = _shakeRight.x * offset.right + _shakeUp.x * offset.up;
          shakeWorldY = _shakeRight.y * offset.right + _shakeUp.y * offset.up;
          shakeWorldZ = _shakeRight.z * offset.right + _shakeUp.z * offset.up;
          lookScale = offset.lookScale;
        }

        this.camera.position.set(
          this.camState.x + shakeWorldX,
          this.camState.y + shakeWorldY,
          this.camState.z + shakeWorldZ,
        );
        this.camera.lookAt(
          this.camState.lookX + shakeWorldX * lookScale,
          this.camState.lookY + shakeWorldY * lookScale,
          this.camState.lookZ + shakeWorldZ * lookScale,
        );

        this.sunLight.position.set(this.tankState.x + 48, 56, this.tankState.z + 36);
        this.sunLight.target.position.set(this.tankState.x, this.tankState.y, this.tankState.z);
        this.sunLight.target.updateMatrixWorld();

        this.emitTargetProjections();
        this.emitRadarFrame();
        this.emitHitMarkerFrame();

        this.hudEmitAccum += frameDt;
        if (combatStateChanged || this.hudEmitAccum >= 0.08) {
          this.hudEmitAccum = 0;
          this.emitHud(combatStateChanged);
        }
      }
    } else if (this.phase === 'gameover') {
      this.effectsPool.syncVisuals(frameDt, groundHeightAt);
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
    window.removeEventListener('pointerdown', this.onMenuGestureBound);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDownBound);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenuBound);
    window.removeEventListener('blur', this.onBlurBound);
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    tankSound.stopMenuMusic();
    tankSound.stopEngine();
    tankSound.stopTurretHum();
    this.env.dispose();
    this.tankRig.dispose();
    for (const rig of this.enemyRigs) {
      rig.dispose();
    }
    for (const rig of this.allyRigs) {
      rig.dispose();
    }
    this.dustPool.dispose();
    this.effectsPool.dispose();
    this.smokePool.dispose();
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
