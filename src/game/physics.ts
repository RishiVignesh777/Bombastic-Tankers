import { ARENA_PLAYABLE_RADIUS, getActivePlayableRadius } from './terrain';

export interface TankControlInput {
  throttle: number; // -1 (reverse) .. 0 .. +1 (forward)
  steer: number; // -1 (turn right / D) .. 0 .. +1 (turn left / A)
}

export type CoverKind = 'bunker' | 'wall' | 'rock';

export const COVER_HP_BY_KIND: Record<CoverKind, number> = {
  rock: 80,
  wall: 120,
  bunker: 160,
};

export interface ObstacleCollider {
  x: number;
  z: number;
  radius: number;
  height?: number;
  id?: string;
  kind?: CoverKind;
  hp?: number;
  maxHp?: number;
  destroyed?: boolean;
}

export type CameraMode = 'chase' | 'gunner';

export interface ReloadState {
  duration: number;
  remaining: number;
}

export interface SmokeScreenState {
  duration: number;
  cooldown: number;
  activeRemaining: number;
  cooldownRemaining: number;
}

export interface SmokeCloudState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  radius: number;
  age: number;
  duration: number;
}

export type TankClassId = 'light' | 'medium' | 'heavy';

export interface TankMovementStats {
  maxForwardSpeed: number;
  maxReverseSpeed: number;
  forwardAccel: number;
  reverseAccel: number;
  maxTurnRate: number;
}

export interface TankClassSpec extends TankMovementStats {
  id: TankClassId;
  name: string;
  role: string;
  tagline: string;
  maxHp: number;
  turretTraverseSpeed: number;
  reloadDuration: number;
  shellDamage: number;
}

export const TANK_CLASSES: Record<TankClassId, TankClassSpec> = {
  light: {
    id: 'light',
    name: 'Light',
    role: 'Scout / Flanker',
    tagline: 'High speed, agile turret, rapid reload, lighter armor.',
    maxHp: 75,
    maxForwardSpeed: 23.5,
    maxReverseSpeed: -11.0,
    forwardAccel: 19.5,
    reverseAccel: 14.0,
    maxTurnRate: 1.95,
    turretTraverseSpeed: 3.3,
    reloadDuration: 2.3,
    shellDamage: 32,
  },
  medium: {
    id: 'medium',
    name: 'Medium',
    role: 'Main Battle Tank',
    tagline: 'Balanced armor, mobility, and standard 105mm gun.',
    maxHp: 100,
    maxForwardSpeed: 18.0,
    maxReverseSpeed: -8.5,
    forwardAccel: 14.5,
    reverseAccel: 11.0,
    maxTurnRate: 1.55,
    turretTraverseSpeed: 2.6,
    reloadDuration: 3.5,
    shellDamage: 40,
  },
  heavy: {
    id: 'heavy',
    name: 'Heavy',
    role: 'Assault Breakthrough',
    tagline: 'Heavy plating and high-damage cannon; slower hull & reload.',
    maxHp: 150,
    maxForwardSpeed: 13.5,
    maxReverseSpeed: -6.5,
    forwardAccel: 10.5,
    reverseAccel: 8.5,
    maxTurnRate: 1.22,
    turretTraverseSpeed: 2.05,
    reloadDuration: 4.8,
    shellDamage: 60,
  },
};

export function getTankClassSpec(tankClass: TankClassId = 'medium'): TankClassSpec {
  return TANK_CLASSES[tankClass] ?? TANK_CLASSES.medium;
}

export interface ShellState {
  active: boolean;
  owner: 'player' | 'enemy' | 'ally';
  shooterId: string;
  shellKind: 'direct' | 'artillery';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  damage: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  splashRadius: number;
  splashMaxDamage: number;
}

export type ArmorArc = 'front' | 'side' | 'rear';

export interface ShellImpact {
  x: number;
  y: number;
  z: number;
  hitType: 'terrain' | 'obstacle' | 'enemy' | 'player' | 'ally';
  sourceOwner?: 'player' | 'enemy' | 'ally';
  shellKind?: 'direct' | 'artillery';
  isSplash?: boolean;
  targetId?: string;
  hitArc?: ArmorArc;
  damage?: number;
  justDestroyed?: boolean;
  coverId?: string;
  coverKind?: CoverKind;
  coverHp?: number;
  coverMaxHp?: number;
  coverDestroyed?: boolean;
}

export interface ArmoredEntity {
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
}

export interface TankState extends ArmoredEntity {
  tankClass: TankClassId;
  shellDamage: number;
  y: number;
  turretWorldYaw: number; // Independent turret world yaw (radians around +Y)
  barrelPitch: number; // Barrel elevation (radians, + = up, - = down)
  forwardSpeed: number; // m/s along hull forward
  angularVelocity: number; // rad/s around +Y
  pitch: number; // Smoothed visual hull pitch (radians)
  roll: number; // Smoothed visual hull roll (radians)
  trackDistance: number; // Cumulative wheel/tread travel distance (m)
  halfWidth: number;
  halfLength: number;
  height: number;
  destroyed: boolean;
  hitFlashTimer: number;
  lastHitArc: ArmorArc | null;
  lastHitDamage: number;
  hitCalloutTimer: number;
}

export type EnemyUnitType = 'tank' | 'artillery';

export interface EnemyWaypoint {
  x: number;
  z: number;
}

export interface EnemyTankState extends TankState {
  id: string;
  label: string;
  unitType: EnemyUnitType;
  faction?: 'enemy' | 'ally';
  isHvt?: boolean;
  zone?: 1 | 2 | 3;
  followOffsetX?: number;
  followOffsetZ?: number;
  radius: number;
  koProgress: number;
  recoilOffset: number;
  flashIntensity: number;
  aiMode: 'patrol' | 'engage';
  waypoints: readonly EnemyWaypoint[];
  waypointIndex: number;
  detectionRange: number;
  preferredRange: number;
  maxBarrelPitch: number;
  losMemoryTimer: number;
  reloadRemaining: number;
  reloadDuration: number;
  telegraphTimer: number;
  strafeSign: 1 | -1;
  strafeSwitchTimer: number;
}

export interface ChaseCameraState {
  x: number;
  y: number;
  z: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  fov: number;
}

export const ARMOR_PARAMS = {
  playerMaxHp: 100,
  enemyMaxHp: 100,
  shellBaseDamage: 40,
  frontMultiplier: 0.5, // Front arc: 20 dmg
  sideMultiplier: 1.0, // Side arc: 40 dmg
  rearMultiplier: 1.5, // Rear arc: 60 dmg
  frontCosThreshold: 0.62,
  rearCosThreshold: -0.62,
} as const;

export const ENEMY_PARAMS = {
  detectionRange: 39.0,
  preferredRange: 25.0,
  patrolSpeed: 6.2,
  engageSpeed: 8.8,
  turretTraverseSpeed: 1.85,
  reloadDuration: 4.5,
  telegraphDuration: 0.48,
  maxYawSpread: 0.068, // +/- ~3.9 deg random horizontal inaccuracy
  maxPitchSpread: 0.026, // +/- ~1.5 deg random vertical inaccuracy
  losMemoryDuration: 3.2,
} as const;

export const ARTILLERY_PARAMS = {
  maxHp: 80,
  detectionRange: 95.0,
  minRange: 12.0,
  preferredRange: 68.0,
  patrolSpeed: 1.4,
  engageSpeed: 1.6,
  turretTraverseSpeed: 1.25,
  reloadDuration: 6.2,
  telegraphDuration: 0.85,
  maxBarrelPitch: 1.15, // ~66 deg indirect fire elevation
  scatterRadius: 5.5,
  splashRadius: 4.8,
  splashMaxDamage: 28,
  directDamage: 48,
} as const;

export const SMOKE_PARAMS = {
  duration: 8.0, // seconds smoke screen conceals
  cooldown: 14.0, // seconds cooldown from deployment before next use
  radius: 9.5, // meters screening radius
} as const;

export const ENEMY_SPAWNS = [
  {
    id: 'enemy-1',
    label: 'Vanguard-1',
    unitType: 'tank' as EnemyUnitType,
    x: -6,
    z: -38,
    yaw: Math.PI,
    waypoints: [
      { x: -6, z: -38 },
      { x: 6, z: -42 },
    ],
    initialReload: 2.3,
  },
  {
    id: 'enemy-2',
    label: 'Jackal-2',
    unitType: 'tank' as EnemyUnitType,
    x: 36,
    z: -22,
    yaw: 1.15,
    waypoints: [
      { x: 36, z: -22 },
      { x: 46, z: -10 },
    ],
    initialReload: 3.1,
  },
  {
    id: 'enemy-3',
    label: 'Dune-3',
    unitType: 'tank' as EnemyUnitType,
    x: -40,
    z: -28,
    yaw: -1.1,
    waypoints: [
      { x: -40, z: -28 },
      { x: -52, z: -14 },
    ],
    initialReload: 2.6,
  },
  {
    id: 'enemy-4',
    label: 'Bastion-4',
    unitType: 'tank' as EnemyUnitType,
    x: 16,
    z: -54,
    yaw: 2.7,
    waypoints: [
      { x: 16, z: -54 },
      { x: 10, z: -72 },
    ],
    initialReload: 3.4,
  },
  {
    id: 'enemy-5',
    label: 'Scorpion-5',
    unitType: 'tank' as EnemyUnitType,
    x: -28,
    z: 48,
    yaw: -0.35,
    waypoints: [
      { x: -28, z: 48 },
      { x: 6, z: 46 },
    ],
    initialReload: 2.8,
  },
  {
    id: 'enemy-6',
    label: 'Howitzer-6',
    unitType: 'artillery' as EnemyUnitType,
    x: -24,
    z: -74,
    yaw: -0.25,
    waypoints: [
      { x: -24, z: -74 },
      { x: -20, z: -75 },
    ],
    initialReload: 4.0,
  },
] as const;

export const TANK_PARAMS = {
  maxForwardSpeed: 18.0, // m/s (~65 km/h)
  maxReverseSpeed: -8.5, // m/s
  forwardAccel: 14.5, // m/s^2
  reverseAccel: 11.0, // m/s^2
  brakeDecel: 26.0, // m/s^2 when opposing current travel
  coastDrag: 2.35, // exponential speed decay rate when throttle == 0
  maxTurnRate: 1.55, // rad/s
  turnAccel: 5.4, // rad/s^2
  turnDrag: 6.2, // exponential angular decay when steer == 0
  turretTraverseSpeed: 2.6, // rad/s independent turret slewing speed
  barrelElevateSpeed: 1.4, // rad/s barrel elevation rate
  minBarrelPitch: -0.14, // ~ -8 deg depression
  maxBarrelPitch: 0.36, // ~ +20.6 deg elevation
  collisionRadius: 2.45, // bounding radius of hull
  halfTrackWidth: 1.45, // meters left/right for terrain tilt sampling
  halfTrackLength: 2.05, // meters front/rear for terrain tilt sampling
  arenaLimit: ARENA_PLAYABLE_RADIUS - 2.5,
} as const;

export const CAMERA_PARAMS = {
  followDistance: 10.6,
  followHeight: 4.35,
  lookAheadDistance: 3.8,
  lookAtHeight: 1.55,
  positionLambda: 6.2,
  lookLambda: 8.5,
  minGroundClearance: 1.35,
  chaseFov: 56,
  gunnerFov: 24,
  fovLambda: 12.0,
} as const;

export function normalizeAngle(angle: number): number {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function createInitialTankState(
  getHeight: (x: number, z: number) => number,
  tankClass: TankClassId = 'medium',
  spawn: { x: number; z: number; yaw: number } = { x: 0, z: 0, yaw: 0 },
): TankState {
  const spec = getTankClassSpec(tankClass);
  return {
    tankClass: spec.id,
    shellDamage: spec.shellDamage,
    x: spawn.x,
    y: getHeight(spawn.x, spawn.z),
    z: spawn.z,
    yaw: spawn.yaw,
    turretWorldYaw: spawn.yaw,
    barrelPitch: 0.03,
    forwardSpeed: 0,
    angularVelocity: 0,
    pitch: 0,
    roll: 0,
    trackDistance: 0,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    halfWidth: 1.75,
    halfLength: 2.55,
    height: 2.35,
    destroyed: false,
    hitFlashTimer: 0,
    lastHitArc: null,
    lastHitDamage: 0,
    hitCalloutTimer: 0,
  };
}

export interface EnemySpawnConfig {
  id: string;
  label: string;
  unitType: EnemyUnitType;
  x: number;
  z: number;
  yaw: number;
  waypoints: readonly EnemyWaypoint[];
  initialReload: number;
  maxHp?: number;
  shellDamage?: number;
  isHvt?: boolean;
  detectionRange?: number;
  reloadDuration?: number;
  zone?: 1 | 2 | 3;
}

export interface AllySpawnConfig {
  id: string;
  label: string;
  x: number;
  z: number;
  yaw: number;
  followOffsetX: number;
  followOffsetZ: number;
  maxHp?: number;
  shellDamage?: number;
  detectionRange?: number;
  reloadDuration?: number;
  initialReload?: number;
}

export function createEnemyTanks(
  getHeight: (x: number, z: number) => number,
  spawns: readonly EnemySpawnConfig[] = ENEMY_SPAWNS,
): EnemyTankState[] {
  return spawns.map((spawn, idx) => {
    const isArtillery = spawn.unitType === 'artillery';
    const maxHp =
      spawn.maxHp ?? (isArtillery ? ARTILLERY_PARAMS.maxHp : ARMOR_PARAMS.enemyMaxHp);
    const shellDamage =
      spawn.shellDamage ??
      (isArtillery ? ARTILLERY_PARAMS.directDamage : ARMOR_PARAMS.shellBaseDamage);
    const defaultDetection = isArtillery
      ? ARTILLERY_PARAMS.detectionRange
      : spawn.isHvt
        ? ENEMY_PARAMS.detectionRange + 6
        : ENEMY_PARAMS.detectionRange;
    const defaultReload = isArtillery
      ? ARTILLERY_PARAMS.reloadDuration
      : ENEMY_PARAMS.reloadDuration;
    return {
      id: spawn.id,
      label: spawn.label,
      unitType: spawn.unitType,
      faction: 'enemy',
      isHvt: Boolean(spawn.isHvt),
      zone: spawn.zone,
      tankClass: 'medium',
      shellDamage,
      x: spawn.x,
      y: getHeight(spawn.x, spawn.z),
      z: spawn.z,
      yaw: spawn.yaw,
      turretWorldYaw: spawn.yaw,
      barrelPitch: isArtillery ? 0.82 : 0.02,
      forwardSpeed: 0,
      angularVelocity: 0,
      pitch: 0,
      roll: 0,
      trackDistance: 0,
      hp: maxHp,
      maxHp,
      halfWidth: 1.75,
      halfLength: 2.55,
      radius: 2.5,
      height: isArtillery ? 2.55 : spawn.isHvt ? 2.65 : 2.4,
      destroyed: false,
      hitFlashTimer: 0,
      koProgress: 0,
      lastHitArc: null,
      lastHitDamage: 0,
      hitCalloutTimer: 0,
      recoilOffset: 0,
      flashIntensity: 0,
      aiMode: 'patrol',
      waypoints: spawn.waypoints,
      waypointIndex: 1,
      detectionRange: spawn.detectionRange ?? defaultDetection,
      preferredRange: isArtillery
        ? ARTILLERY_PARAMS.preferredRange
        : ENEMY_PARAMS.preferredRange,
      maxBarrelPitch: isArtillery
        ? ARTILLERY_PARAMS.maxBarrelPitch
        : TANK_PARAMS.maxBarrelPitch,
      losMemoryTimer: 0,
      reloadRemaining: spawn.initialReload,
      reloadDuration: spawn.reloadDuration ?? defaultReload,
      telegraphTimer: 0,
      strafeSign: idx % 2 === 0 ? 1 : -1,
      strafeSwitchTimer: 2.6 + idx * 0.4,
    };
  });
}

export function createAllyTanks(
  getHeight: (x: number, z: number) => number,
  spawns: readonly AllySpawnConfig[],
): EnemyTankState[] {
  return spawns.map((spawn, idx) => {
    const maxHp = spawn.maxHp ?? 115;
    const shellDamage = spawn.shellDamage ?? 30;
    return {
      id: spawn.id,
      label: spawn.label,
      unitType: 'tank',
      faction: 'ally',
      isHvt: false,
      followOffsetX: spawn.followOffsetX,
      followOffsetZ: spawn.followOffsetZ,
      tankClass: 'medium',
      shellDamage,
      x: spawn.x,
      y: getHeight(spawn.x, spawn.z),
      z: spawn.z,
      yaw: spawn.yaw,
      turretWorldYaw: spawn.yaw,
      barrelPitch: 0.02,
      forwardSpeed: 0,
      angularVelocity: 0,
      pitch: 0,
      roll: 0,
      trackDistance: 0,
      hp: maxHp,
      maxHp,
      halfWidth: 1.75,
      halfLength: 2.55,
      radius: 2.5,
      height: 2.45,
      destroyed: false,
      hitFlashTimer: 0,
      koProgress: 0,
      lastHitArc: null,
      lastHitDamage: 0,
      hitCalloutTimer: 0,
      recoilOffset: 0,
      flashIntensity: 0,
      aiMode: 'patrol',
      waypoints: [{ x: spawn.x, z: spawn.z }],
      waypointIndex: 0,
      detectionRange: spawn.detectionRange ?? 54,
      preferredRange: 30,
      maxBarrelPitch: TANK_PARAMS.maxBarrelPitch,
      losMemoryTimer: 0,
      reloadRemaining: spawn.initialReload ?? 2.0 + idx * 0.45,
      reloadDuration: spawn.reloadDuration ?? 5.4,
      telegraphTimer: 0,
      strafeSign: idx % 2 === 0 ? 1 : -1,
      strafeSwitchTimer: 2.8 + idx * 0.4,
    };
  });
}

/**
 * Classifies an impact point relative to an armored vehicle's hull yaw:
 * forward vector is (-sin(yaw), -cos(yaw)).
 */
export function classifyArmorHitArc(
  targetYaw: number,
  offsetX: number,
  offsetZ: number,
  fallbackOutwardX = 0,
  fallbackOutwardZ = 0,
): ArmorArc {
  const fwdX = -Math.sin(targetYaw);
  const fwdZ = -Math.cos(targetYaw);

  let dirX = offsetX;
  let dirZ = offsetZ;
  let len = Math.hypot(dirX, dirZ);
  if (len < 1e-4) {
    dirX = fallbackOutwardX;
    dirZ = fallbackOutwardZ;
    len = Math.hypot(dirX, dirZ);
  }
  if (len < 1e-4) {
    return 'front';
  }

  const forwardDot = (dirX / len) * fwdX + (dirZ / len) * fwdZ;
  if (forwardDot >= ARMOR_PARAMS.frontCosThreshold) return 'front';
  if (forwardDot <= ARMOR_PARAMS.rearCosThreshold) return 'rear';
  return 'side';
}

export function computeDirectionalDamage(
  arc: ArmorArc,
  baseDamage: number = ARMOR_PARAMS.shellBaseDamage,
): number {
  const mult =
    arc === 'front'
      ? ARMOR_PARAMS.frontMultiplier
      : arc === 'rear'
        ? ARMOR_PARAMS.rearMultiplier
        : ARMOR_PARAMS.sideMultiplier;
  return Math.round(baseDamage * mult);
}

/**
 * Applies facing-based armor damage to any ArmoredEntity (player tank or practice target).
 */
export function applyArmoredHit(
  entity: ArmoredEntity,
  impactX: number,
  impactZ: number,
  fallbackOutwardX = 0,
  fallbackOutwardZ = 0,
  baseDamage: number = ARMOR_PARAMS.shellBaseDamage,
): { arc: ArmorArc; damage: number; hpRemaining: number; justDestroyed: boolean } {
  const arc = classifyArmorHitArc(
    entity.yaw,
    impactX - entity.x,
    impactZ - entity.z,
    fallbackOutwardX,
    fallbackOutwardZ,
  );
  const damage = computeDirectionalDamage(arc, baseDamage);
  const prevHp = entity.hp;
  entity.hp = Math.max(0, entity.hp - damage);
  const justDestroyed = prevHp > 0 && entity.hp === 0;
  return { arc, damage, hpRemaining: entity.hp, justDestroyed };
}

export function createInitialCameraState(tank: TankState): ChaseCameraState {
  const sinY = Math.sin(tank.yaw);
  const cosY = Math.cos(tank.yaw);
  // Forward vector is (-sinY, 0, -cosY), so behind is (+sinY, 0, +cosY)
  return {
    x: tank.x + sinY * CAMERA_PARAMS.followDistance,
    y: tank.y + CAMERA_PARAMS.followHeight,
    z: tank.z + cosY * CAMERA_PARAMS.followDistance,
    lookX: tank.x - sinY * CAMERA_PARAMS.lookAheadDistance,
    lookY: tank.y + CAMERA_PARAMS.lookAtHeight,
    lookZ: tank.z - cosY * CAMERA_PARAMS.lookAheadDistance,
    fov: CAMERA_PARAMS.chaseFov,
  };
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function moveTowardAngle(current: number, target: number, maxStep: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxStep) return normalizeAngle(target);
  return normalizeAngle(current + Math.sign(diff) * maxStep);
}

/**
 * Computes desired turret world yaw and barrel pitch to aim at a 3D world point.
 */
export function aimAnglesToWorldPoint(
  tank: TankState,
  targetX: number,
  targetY: number,
  targetZ: number,
): { yaw: number; pitch: number } {
  const pivotY = tank.y + 1.56;
  const dx = targetX - tank.x;
  const dz = targetZ - tank.z;
  const dy = targetY - pivotY;
  const horizDist = Math.max(0.5, Math.hypot(dx, dz));

  // Forward is (-sin(yaw), 0, -cos(yaw)) => yaw = atan2(-dx, -dz)
  const yaw = Math.atan2(-dx, -dz);
  const pitch = clamp(
    Math.atan2(dy, horizDist),
    TANK_PARAMS.minBarrelPitch,
    TANK_PARAMS.maxBarrelPitch,
  );
  return { yaw, pitch };
}

/**
 * Smoothly traverses the independent turret + barrel toward desired world angles.
 * Remains independent of hull rotation.
 */
export function stepTurretAim(
  state: TankState,
  targetWorldYaw: number,
  targetBarrelPitch: number,
  rawDt: number,
  traverseSpeed: number = TANK_PARAMS.turretTraverseSpeed,
  maxPitch: number = TANK_PARAMS.maxBarrelPitch,
): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt <= 0) return;

  const maxYawStep = traverseSpeed * dt;
  state.turretWorldYaw = moveTowardAngle(state.turretWorldYaw, targetWorldYaw, maxYawStep);

  const clampedPitch = clamp(
    targetBarrelPitch,
    TANK_PARAMS.minBarrelPitch,
    maxPitch,
  );
  const maxPitchStep = TANK_PARAMS.barrelElevateSpeed * dt;
  const pitchDiff = clampedPitch - state.barrelPitch;
  if (Math.abs(pitchDiff) <= maxPitchStep) {
    state.barrelPitch = clampedPitch;
  } else {
    state.barrelPitch += Math.sign(pitchDiff) * maxPitchStep;
  }
}

/**
 * Advances tank driving physics with longitudinal & angular momentum/inertia,
 * terrain surface alignment, and sliding obstacle collision.
 */
export function stepTankPhysics(
  state: TankState,
  input: TankControlInput,
  obstacles: readonly ObstacleCollider[],
  getHeight: (x: number, z: number) => number,
  rawDt: number,
  maxForwardSpeed: number = TANK_PARAMS.maxForwardSpeed,
  movementStats?: Partial<TankMovementStats>,
): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt <= 0) return;

  const effMaxForward = movementStats?.maxForwardSpeed ?? maxForwardSpeed;
  const effMaxReverse = movementStats?.maxReverseSpeed ?? TANK_PARAMS.maxReverseSpeed;
  const effForwardAccel = movementStats?.forwardAccel ?? TANK_PARAMS.forwardAccel;
  const effReverseAccel = movementStats?.reverseAccel ?? TANK_PARAMS.reverseAccel;
  const effMaxTurnRate = movementStats?.maxTurnRate ?? TANK_PARAMS.maxTurnRate;

  const throttle = clamp(input.throttle, -1, 1);
  const steer = clamp(input.steer, -1, 1);

  // 1. Longitudinal speed with engine torque, braking, and rolling coast drag
  if (Math.abs(throttle) > 0.01) {
    const opposingMotion =
      (throttle > 0 && state.forwardSpeed < -0.25) ||
      (throttle < 0 && state.forwardSpeed > 0.25);

    if (opposingMotion) {
      const sign = throttle > 0 ? 1 : -1;
      state.forwardSpeed += sign * TANK_PARAMS.brakeDecel * dt;
    } else if (throttle > 0) {
      state.forwardSpeed += throttle * effForwardAccel * dt;
    } else {
      state.forwardSpeed += throttle * effReverseAccel * dt;
    }
    state.forwardSpeed = clamp(
      state.forwardSpeed,
      effMaxReverse,
      effMaxForward,
    );
  } else {
    state.forwardSpeed *= Math.exp(-TANK_PARAMS.coastDrag * dt);
    if (Math.abs(state.forwardSpeed) < 0.02) {
      state.forwardSpeed = 0;
    }
  }

  // 2. Angular velocity (tank-style hull rotation with rotational inertia)
  if (Math.abs(steer) > 0.01) {
    const targetAngular = steer * effMaxTurnRate;
    const diff = targetAngular - state.angularVelocity;
    const step = clamp(diff, -TANK_PARAMS.turnAccel * dt, TANK_PARAMS.turnAccel * dt);
    state.angularVelocity += step;
  } else {
    state.angularVelocity *= Math.exp(-TANK_PARAMS.turnDrag * dt);
    if (Math.abs(state.angularVelocity) < 0.005) {
      state.angularVelocity = 0;
    }
  }

  state.yaw = normalizeAngle(state.yaw + state.angularVelocity * dt);

  // 3. Translate along hull forward vector: (-sin(yaw), 0, -cos(yaw))
  const sinY = Math.sin(state.yaw);
  const cosY = Math.cos(state.yaw);
  const fwdX = -sinY;
  const fwdZ = -cosY;
  const rightX = cosY;
  const rightZ = -sinY;

  const prevX = state.x;
  const prevZ = state.z;

  state.x += fwdX * state.forwardSpeed * dt;
  state.z += fwdZ * state.forwardSpeed * dt;

  // 4. Resolve obstacle collisions (circle push-out + velocity slide)
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (obs.destroyed) continue;
    const dx = state.x - obs.x;
    const dz = state.z - obs.z;
    const minDist = TANK_PARAMS.collisionRadius + obs.radius;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq);
      let nx = 1;
      let nz = 0;
      if (dist > 1e-5) {
        nx = dx / dist;
        nz = dz / dist;
      }
      const overlap = minDist - dist;
      state.x += nx * overlap;
      state.z += nz * overlap;

      // Dampen speed component pushing into obstacle
      const approach = fwdX * state.forwardSpeed * nx + fwdZ * state.forwardSpeed * nz;
      if (approach < 0) {
        state.forwardSpeed *= 0.65;
      }
    }
  }

  // 5. Keep within outer playable basin
  const radialSq = state.x * state.x + state.z * state.z;
  const limit = Math.max(20, getActivePlayableRadius() - 2.5);
  if (radialSq > limit * limit) {
    const radial = Math.sqrt(radialSq);
    state.x = (state.x / radial) * limit;
    state.z = (state.z / radial) * limit;
    state.forwardSpeed *= 0.7;
  }

  // Track distance traveled (signed for forward/reverse wheel spin)
  const movedX = state.x - prevX;
  const movedZ = state.z - prevZ;
  const signedTravel = movedX * fwdX + movedZ * fwdZ;
  state.trackDistance += signedTravel;

  // 6. Terrain height & 4-corner track suspension pitch/roll alignment
  const hw = TANK_PARAMS.halfTrackWidth;
  const hl = TANK_PARAMS.halfTrackLength;

  const hFL = getHeight(state.x + fwdX * hl - rightX * hw, state.z + fwdZ * hl - rightZ * hw);
  const hFR = getHeight(state.x + fwdX * hl + rightX * hw, state.z + fwdZ * hl + rightZ * hw);
  const hRL = getHeight(state.x - fwdX * hl - rightX * hw, state.z - fwdZ * hl - rightZ * hw);
  const hRR = getHeight(state.x - fwdX * hl + rightX * hw, state.z - fwdZ * hl + rightZ * hw);
  const hCenter = getHeight(state.x, state.z);

  const avgTrackHeight = Math.max(hCenter, (hFL + hFR + hRL + hRR) * 0.25);
  state.y = damp(state.y, avgTrackHeight, 16.0, dt);

  const frontAvg = (hFL + hFR) * 0.5;
  const rearAvg = (hRL + hRR) * 0.5;
  const leftAvg = (hFL + hRL) * 0.5;
  const rightAvg = (hFR + hRR) * 0.5;

  const targetPitch = Math.atan2(frontAvg - rearAvg, hl * 2);
  const targetRoll = Math.atan2(leftAvg - rightAvg, hw * 2);

  state.pitch = damp(state.pitch, clamp(targetPitch, -0.45, 0.45), 11.0, dt);
  state.roll = damp(state.roll, clamp(targetRoll, -0.45, 0.45), 11.0, dt);
}

/**
 * Updates the third-person chase camera behind and above the tank,
 * smoothly damping position, look target, and FOV while preventing ground clipping.
 */
export function stepChaseCamera(
  cam: ChaseCameraState,
  tank: TankState,
  getHeight: (x: number, z: number) => number,
  rawDt: number,
): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt <= 0) return;

  const sinY = Math.sin(tank.yaw);
  const cosY = Math.cos(tank.yaw);

  const speedFactor = clamp(Math.abs(tank.forwardSpeed) / TANK_PARAMS.maxForwardSpeed, 0, 1);
  const dynamicDistance = CAMERA_PARAMS.followDistance + speedFactor * 1.4;
  const dynamicHeight = CAMERA_PARAMS.followHeight + speedFactor * 0.35;

  const desiredX = tank.x + sinY * dynamicDistance;
  const desiredZ = tank.z + cosY * dynamicDistance;
  const desiredY = tank.y + dynamicHeight;

  cam.x = damp(cam.x, desiredX, CAMERA_PARAMS.positionLambda, dt);
  cam.z = damp(cam.z, desiredZ, CAMERA_PARAMS.positionLambda, dt);
  cam.y = damp(cam.y, desiredY, CAMERA_PARAMS.positionLambda, dt);

  // Prevent camera from dipping below terrain surface
  const groundAtCam = getHeight(cam.x, cam.z);
  const minCamY = groundAtCam + CAMERA_PARAMS.minGroundClearance;
  if (cam.y < minCamY) {
    cam.y = minCamY;
  }

  const desiredLookX = tank.x - sinY * CAMERA_PARAMS.lookAheadDistance;
  const desiredLookZ = tank.z - cosY * CAMERA_PARAMS.lookAheadDistance;
  const desiredLookY = tank.y + CAMERA_PARAMS.lookAtHeight;

  cam.lookX = damp(cam.lookX, desiredLookX, CAMERA_PARAMS.lookLambda, dt);
  cam.lookY = damp(cam.lookY, desiredLookY, CAMERA_PARAMS.lookLambda, dt);
  cam.lookZ = damp(cam.lookZ, desiredLookZ, CAMERA_PARAMS.lookLambda, dt);
  cam.fov = damp(cam.fov, CAMERA_PARAMS.chaseFov, CAMERA_PARAMS.fovLambda, dt);
}

/**
 * Updates the zoomed gunner sight camera directly from the barrel/optic world pose
 * so the center reticle stays locked straight down the barrel line of sight.
 */
export function stepGunnerCamera(
  cam: ChaseCameraState,
  eyeX: number,
  eyeY: number,
  eyeZ: number,
  lookX: number,
  lookY: number,
  lookZ: number,
  rawDt: number,
): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt <= 0) return;

  cam.x = damp(cam.x, eyeX, 24.0, dt);
  cam.y = damp(cam.y, eyeY, 24.0, dt);
  cam.z = damp(cam.z, eyeZ, 24.0, dt);
  cam.lookX = damp(cam.lookX, lookX, 28.0, dt);
  cam.lookY = damp(cam.lookY, lookY, 28.0, dt);
  cam.lookZ = damp(cam.lookZ, lookZ, 28.0, dt);
  cam.fov = damp(cam.fov, CAMERA_PARAMS.gunnerFov, CAMERA_PARAMS.fovLambda, dt);
}

export const CAMERA_SHAKE_PARAMS = {
  fireTrauma: 0.56,
  hitFrontSideTrauma: 0.68,
  hitRearTrauma: 0.85,
  decayPerSec: 2.6,
  chaseMaxAmp: 0.42,
  gunnerMaxAmp: 0.085,
  gunnerLookScale: 0.35,
  chaseLookScale: 0.5,
} as const;

/**
 * Pure camera-local (right, up) shake offset computed from trauma^2 so firing
 * and incoming hits feel crisp and brief without disrupting aim.
 */
export function computeCameraShakeOffset(
  trauma: number,
  seed: number,
  mode: CameraMode,
): { right: number; up: number; lookScale: number; magnitude: number } {
  const t = clamp(trauma, 0, 1);
  if (t <= 0.001) {
    return { right: 0, up: 0, lookScale: 0, magnitude: 0 };
  }
  const maxAmp =
    mode === 'gunner'
      ? CAMERA_SHAKE_PARAMS.gunnerMaxAmp
      : CAMERA_SHAKE_PARAMS.chaseMaxAmp;
  const magnitude = t * t * maxAmp;
  return {
    right: Math.sin(seed * 1.73) * magnitude,
    up: Math.cos(seed * 2.31) * magnitude * 0.85,
    lookScale:
      mode === 'gunner'
        ? CAMERA_SHAKE_PARAMS.gunnerLookScale
        : CAMERA_SHAKE_PARAMS.chaseLookScale,
    magnitude,
  };
}

/**
 * Returns compass heading in degrees [0..359], where 0 is North (-Z) and 90 is East (+X).
 */
export function tankHeadingDegrees(yaw: number): number {
  const deg = ((-yaw * 180) / Math.PI) % 360;
  return Math.round((deg + 360) % 360) % 360;
}

export const BALLISTICS_PARAMS = {
  reloadDuration: 3.5, // seconds between shots (3-4s window)
  muzzleSpeed: 82.0, // m/s initial shell velocity
  gravity: 14.5, // m/s^2 downward acceleration for slight gravity drop
  maxFlightTime: 4.5, // seconds before out-of-bounds expiry
} as const;

export function createInitialReloadState(
  duration: number = BALLISTICS_PARAMS.reloadDuration,
): ReloadState {
  return { duration, remaining: 0 };
}

export function canFire(reload: ReloadState): boolean {
  return reload.remaining <= 0.0001;
}

export function triggerReload(reload: ReloadState): boolean {
  if (!canFire(reload)) return false;
  reload.remaining = reload.duration;
  return true;
}

/**
 * Advances reload timer and returns normalized progress [0..1] (1 = ready).
 * Returns `justFinished = true` on the frame cooldown crosses to 0.
 */
export function stepReload(
  reload: ReloadState,
  rawDt: number,
): { ready: boolean; progress: number; remaining: number; justFinished: boolean } {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  const wasReloading = reload.remaining > 0;
  if (wasReloading && dt > 0) {
    reload.remaining = Math.max(0, reload.remaining - dt);
  }
  const ready = reload.remaining <= 0.0001;
  const progress =
    reload.duration > 0 ? clamp(1 - reload.remaining / reload.duration, 0, 1) : 1;
  return {
    ready,
    progress,
    remaining: reload.remaining,
    justFinished: wasReloading && ready,
  };
}

export function spawnShell(
  pool: ShellState[],
  muzzleX: number,
  muzzleY: number,
  muzzleZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  speed: number = BALLISTICS_PARAMS.muzzleSpeed,
  owner: 'player' | 'enemy' | 'ally' = 'player',
  shooterId = 'player',
  damage: number = ARMOR_PARAMS.shellBaseDamage,
): boolean {
  const len = Math.hypot(dirX, dirY, dirZ);
  if (len < 1e-6) return false;
  const inv = 1 / len;
  for (let i = 0; i < pool.length; i++) {
    const s = pool[i];
    if (!s.active) {
      s.active = true;
      s.owner = owner;
      s.shooterId = shooterId;
      s.shellKind = 'direct';
      s.x = muzzleX;
      s.y = muzzleY;
      s.z = muzzleZ;
      s.vx = dirX * inv * speed;
      s.vy = dirY * inv * speed;
      s.vz = dirZ * inv * speed;
      s.age = 0;
      s.maxAge = BALLISTICS_PARAMS.maxFlightTime;
      s.damage = damage;
      s.targetX = 0;
      s.targetY = 0;
      s.targetZ = 0;
      s.splashRadius = 0;
      s.splashMaxDamage = 0;
      return true;
    }
  }
  return false;
}

/**
 * Solves initial velocity vector for a high-arc indirect artillery shell
 * landing at (targetX, targetY, targetZ) under BALLISTICS_PARAMS.gravity.
 */
export function solveArtilleryLaunch(
  muzzleX: number,
  muzzleY: number,
  muzzleZ: number,
  targetX: number,
  targetY: number,
  targetZ: number,
  gravity: number = BALLISTICS_PARAMS.gravity,
): { vx: number; vy: number; vz: number; flightTime: number; yaw: number; pitch: number } {
  const dx = targetX - muzzleX;
  const dz = targetZ - muzzleZ;
  const dy = targetY - muzzleY;
  const horizDist = Math.hypot(dx, dz);
  const flightTime = clamp(2.1 + horizDist * 0.022, 2.2, 4.2);
  const vx = dx / flightTime;
  const vz = dz / flightTime;
  const vy = (dy + 0.5 * gravity * flightTime * flightTime) / flightTime;
  const horizSpeed = Math.max(0.01, Math.hypot(vx, vz));
  const yaw = Math.atan2(-vx, -vz);
  const pitch = Math.atan2(vy, horizSpeed);
  return { vx, vy, vz, flightTime, yaw, pitch };
}

export function spawnArtilleryShell(
  pool: ShellState[],
  muzzleX: number,
  muzzleY: number,
  muzzleZ: number,
  targetX: number,
  targetY: number,
  targetZ: number,
  shooterId: string,
  directDamage: number = ARTILLERY_PARAMS.directDamage,
  splashRadius: number = ARTILLERY_PARAMS.splashRadius,
  splashMaxDamage: number = ARTILLERY_PARAMS.splashMaxDamage,
): boolean {
  const launch = solveArtilleryLaunch(
    muzzleX,
    muzzleY,
    muzzleZ,
    targetX,
    targetY,
    targetZ,
  );
  for (let i = 0; i < pool.length; i++) {
    const s = pool[i];
    if (!s.active) {
      s.active = true;
      s.owner = 'enemy';
      s.shooterId = shooterId;
      s.shellKind = 'artillery';
      s.x = muzzleX;
      s.y = muzzleY;
      s.z = muzzleZ;
      s.vx = launch.vx;
      s.vy = launch.vy;
      s.vz = launch.vz;
      s.age = 0;
      s.maxAge = Math.max(5.6, launch.flightTime + 1.4);
      s.damage = directDamage;
      s.targetX = targetX;
      s.targetY = targetY;
      s.targetZ = targetZ;
      s.splashRadius = splashRadius;
      s.splashMaxDamage = splashMaxDamage;
      return true;
    }
  }
  return false;
}

export function createInitialSmokeState(): SmokeScreenState {
  return {
    duration: SMOKE_PARAMS.duration,
    cooldown: SMOKE_PARAMS.cooldown,
    activeRemaining: 0,
    cooldownRemaining: 0,
  };
}

export function canDeploySmoke(smoke: SmokeScreenState): boolean {
  return smoke.cooldownRemaining <= 0.0001;
}

export function deploySmokeScreen(
  smoke: SmokeScreenState,
  cloud: SmokeCloudState,
  x: number,
  y: number,
  z: number,
): boolean {
  if (!canDeploySmoke(smoke)) return false;
  smoke.activeRemaining = smoke.duration;
  smoke.cooldownRemaining = smoke.cooldown;
  cloud.active = true;
  cloud.x = x;
  cloud.y = y;
  cloud.z = z;
  cloud.radius = SMOKE_PARAMS.radius;
  cloud.age = 0;
  cloud.duration = smoke.duration;
  return true;
}

export function stepSmokeScreen(
  smoke: SmokeScreenState,
  cloud: SmokeCloudState,
  rawDt: number,
): { active: boolean; ready: boolean; concealedChanged?: boolean } {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt > 0) {
    if (smoke.activeRemaining > 0) {
      smoke.activeRemaining = Math.max(0, smoke.activeRemaining - dt);
    }
    if (smoke.cooldownRemaining > 0) {
      smoke.cooldownRemaining = Math.max(0, smoke.cooldownRemaining - dt);
    }
    if (cloud.active) {
      cloud.age += dt;
      if (cloud.age >= cloud.duration || smoke.activeRemaining <= 0.0001) {
        cloud.active = false;
      }
    }
  }
  return {
    active: smoke.activeRemaining > 0.0001,
    ready: canDeploySmoke(smoke),
  };
}

export function isPointInSmoke(
  x: number,
  z: number,
  clouds: readonly SmokeCloudState[],
): boolean {
  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    if (!c.active) continue;
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dz * dz <= c.radius * c.radius) {
      return true;
    }
  }
  return false;
}

export function segmentIntersectsSmoke(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  clouds: readonly SmokeCloudState[],
): boolean {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const lenSq = dx * dx + dz * dz;
  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    if (!c.active) continue;
    const effR = c.radius * 0.92;
    if (lenSq < 1e-4) {
      if (Math.hypot(fromX - c.x, fromZ - c.z) <= effR) return true;
      continue;
    }
    const t = clamp(((c.x - fromX) * dx + (c.z - fromZ) * dz) / lenSq, 0, 1);
    const closestX = fromX + dx * t;
    const closestZ = fromZ + dz * t;
    if (Math.hypot(c.x - closestX, c.z - closestZ) <= effR) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether an enemy has unobstructed line-of-sight to a target position
 * across static arena obstacles (bunkers, walls, tall boulders), terrain ridges,
 * and active tactical smoke screens.
 */
export function hasLineOfSight(
  fromX: number,
  fromY: number,
  fromZ: number,
  toX: number,
  toY: number,
  toZ: number,
  obstacles: readonly ObstacleCollider[],
  getHeight: (x: number, z: number) => number,
  smokeClouds: readonly SmokeCloudState[] = [],
): boolean {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-4) return true;

  // 0. Check smoke screen concealment (blocks sight into, out of, or across the cloud)
  if (smokeClouds.length > 0 && segmentIntersectsSmoke(fromX, fromZ, toX, toZ, smokeClouds)) {
    return false;
  }

  // 1. Check solid vertical obstacles (bunkers, walls, boulders tall enough to block turret sight)
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (obs.destroyed || (obs.height ?? 2.6) < 1.35) continue;
    const t = clamp(((obs.x - fromX) * dx + (obs.z - fromZ) * dz) / lenSq, 0, 1);
    if (t <= 0.02 || t >= 0.98) continue;
    const closestX = fromX + dx * t;
    const closestZ = fromZ + dz * t;
    const dist = Math.hypot(obs.x - closestX, obs.z - closestZ);
    if (dist < obs.radius * 0.88) {
      return false;
    }
  }

  // 2. Check terrain ridgeline occlusion along 6 interior samples
  const startEyeY = fromY + 1.55;
  const endTargetY = toY + 1.35;
  const samples = 6;
  for (let s = 1; s < samples; s++) {
    const frac = s / samples;
    const sx = fromX + dx * frac;
    const sz = fromZ + dz * frac;
    const lineY = startEyeY + (endTargetY - startEyeY) * frac;
    if (getHeight(sx, sz) > lineY + 0.3) {
      return false;
    }
  }

  return true;
}

export function hasBlastLineOfSight(
  fromX: number,
  fromY: number,
  fromZ: number,
  toX: number,
  toY: number,
  toZ: number,
  obstacles: readonly ObstacleCollider[],
  getHeight: (x: number, z: number) => number,
): boolean {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-4) return true;

  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (obs.destroyed || (obs.height ?? 2.6) < 1.35) continue;
    const t = clamp(((obs.x - fromX) * dx + (obs.z - fromZ) * dz) / lenSq, 0, 1);
    if (t <= 0.02 || t >= 0.98) continue;
    const closestX = fromX + dx * t;
    const closestZ = fromZ + dz * t;
    const dist = Math.hypot(obs.x - closestX, obs.z - closestZ);
    if (dist < obs.radius * 0.92) {
      return false;
    }
  }

  const startY = fromY + 0.35;
  const endY = toY + 0.9;
  const samples = 5;
  for (let s = 1; s < samples; s++) {
    const frac = s / samples;
    const sx = fromX + dx * frac;
    const sz = fromZ + dz * frac;
    const lineY = startY + (endY - startY) * frac;
    if (getHeight(sx, sz) > lineY + 0.35) {
      return false;
    }
  }
  return true;
}

export interface EnemyAiStepResult {
  shouldFire: boolean;
  fireKind: 'direct' | 'artillery';
  fireYaw: number;
  firePitch: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  telegraphStarted: boolean;
}

/**
 * Steps a single AI enemy unit (standard combat tank or stationary/creeping howitzer artillery):
 * - Tanks patrol waypoints, acquire LOS within 39m, strafe/reposition, and fire direct shells.
 * - Artillery creeps slowly in its firing nest, detects within 95m without needing horizontal LOS,
 *   elevates its howitzer skyward, and lobs high-arcing indirect shells near the player.
 */
export function stepEnemyAI(
  enemy: EnemyTankState,
  player: TankState,
  obstacles: readonly ObstacleCollider[],
  getHeight: (x: number, z: number) => number,
  rawDt: number,
  rng: () => number = Math.random,
  smokeClouds: readonly SmokeCloudState[] = [],
  allies: readonly EnemyTankState[] = [],
): EnemyAiStepResult {
  const result: EnemyAiStepResult = {
    shouldFire: false,
    fireKind: enemy.unitType === 'artillery' ? 'artillery' : 'direct',
    fireYaw: enemy.turretWorldYaw,
    firePitch: enemy.barrelPitch,
    targetX: player.x,
    targetY: player.y,
    targetZ: player.z,
    telegraphStarted: false,
  };

  if (enemy.destroyed) {
    enemy.forwardSpeed = 0;
    enemy.angularVelocity = 0;
    return result;
  }

  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt <= 0) return result;

  if (enemy.reloadRemaining > 0) {
    enemy.reloadRemaining = Math.max(0, enemy.reloadRemaining - dt);
  }

  // Pick closest live hostile target (player or allied AI tank) for direct/indirect fire
  let target: TankState = player;
  let distToTarget = Math.hypot(player.x - enemy.x, player.z - enemy.z);
  if (player.destroyed) distToTarget = Infinity;
  if (allies.length > 0 && enemy.unitType !== 'artillery') {
    for (let i = 0; i < allies.length; i++) {
      const ally = allies[i];
      if (ally.destroyed) continue;
      const d = Math.hypot(ally.x - enemy.x, ally.z - enemy.z);
      if (d <= enemy.detectionRange && d + 2.5 < distToTarget) {
        const allyLos = hasLineOfSight(
          enemy.x,
          enemy.y,
          enemy.z,
          ally.x,
          ally.y,
          ally.z,
          obstacles,
          getHeight,
          smokeClouds,
        );
        if (allyLos) {
          target = ally;
          distToTarget = d;
        }
      }
    }
  } else if (allies.length > 0 && player.destroyed) {
    for (let i = 0; i < allies.length; i++) {
      const ally = allies[i];
      if (ally.destroyed) continue;
      const d = Math.hypot(ally.x - enemy.x, ally.z - enemy.z);
      if (d < distToTarget) {
        target = ally;
        distToTarget = d;
      }
    }
  }

  const toTargetX = target.x - enemy.x;
  const toTargetZ = target.z - enemy.z;
  const distToPlayer = Number.isFinite(distToTarget) ? distToTarget : Math.hypot(player.x - enemy.x, player.z - enemy.z);
  const targetInSmoke =
    smokeClouds.length > 0 && isPointInSmoke(target.x, target.z, smokeClouds);

  if (enemy.unitType === 'artillery') {
    // Smoke breaks forward observation / spotter targeting for indirect artillery
    const inArtilleryBand =
      !target.destroyed &&
      !targetInSmoke &&
      distToPlayer <= enemy.detectionRange &&
      distToPlayer >= ARTILLERY_PARAMS.minRange;

    if (inArtilleryBand) {
      enemy.aiMode = 'engage';
      enemy.losMemoryTimer = ENEMY_PARAMS.losMemoryDuration;
    } else if (enemy.aiMode === 'engage') {
      const decayMult = targetInSmoke ? 3.5 : 1.0;
      enemy.losMemoryTimer = Math.max(0, enemy.losMemoryTimer - dt * decayMult);
      enemy.telegraphTimer = 0;
      if (enemy.losMemoryTimer <= 0 || target.destroyed) {
        enemy.aiMode = 'patrol';
      }
    }

    // Minimal creep between nest waypoints while staying mostly anchored
    const wp = enemy.waypoints[enemy.waypointIndex % enemy.waypoints.length];
    let goalX = wp.x;
    let goalZ = wp.z;
    if (Math.hypot(goalX - enemy.x, goalZ - enemy.z) < 1.5) {
      enemy.waypointIndex = (enemy.waypointIndex + 1) % enemy.waypoints.length;
      const nextWp = enemy.waypoints[enemy.waypointIndex];
      goalX = nextWp.x;
      goalZ = nextWp.z;
    }

    let throttle = 0;
    let steer = 0;
    const gdx = goalX - enemy.x;
    const gdz = goalZ - enemy.z;
    const gDist = Math.hypot(gdx, gdz);
    if (enemy.aiMode === 'patrol' && gDist > 1.2) {
      const desiredHullYaw = Math.atan2(-gdx, -gdz);
      const yawErr = normalizeAngle(desiredHullYaw - enemy.yaw);
      steer = clamp(yawErr * 1.1, -0.5, 0.5);
      throttle = Math.abs(yawErr) > 0.7 ? 0.12 : 0.4;
    } else if (enemy.aiMode === 'engage') {
      // Gently pivot hull roughly toward target's quadrant without driving out of nest
      const desiredHullYaw = Math.atan2(-toTargetX, -toTargetZ);
      const yawErr = normalizeAngle(desiredHullYaw - enemy.yaw);
      steer = Math.abs(yawErr) > 0.14 ? clamp(yawErr * 0.7, -0.45, 0.45) : 0;
      throttle = 0;
    }

    stepTankPhysics(
      enemy,
      { throttle, steer },
      obstacles,
      getHeight,
      dt,
      enemy.aiMode === 'engage'
        ? ARTILLERY_PARAMS.engageSpeed
        : ARTILLERY_PARAMS.patrolSpeed,
    );

    const desiredYaw =
      enemy.aiMode === 'engage' ? Math.atan2(-toTargetX, -toTargetZ) : enemy.yaw;
    const rangeNorm = clamp(distToPlayer / enemy.detectionRange, 0, 1);
    const desiredPitch =
      enemy.aiMode === 'engage'
        ? clamp(0.76 + (1 - rangeNorm) * 0.32, 0.58, ARTILLERY_PARAMS.maxBarrelPitch)
        : 0.82;

    stepTurretAim(
      enemy,
      desiredYaw,
      desiredPitch,
      dt,
      ARTILLERY_PARAMS.turretTraverseSpeed,
      ARTILLERY_PARAMS.maxBarrelPitch,
    );

    if (enemy.aiMode === 'engage' && inArtilleryBand) {
      const turretErr = Math.abs(normalizeAngle(desiredYaw - enemy.turretWorldYaw));
      if (enemy.telegraphTimer > 0) {
        enemy.telegraphTimer = Math.max(0, enemy.telegraphTimer - dt);
        if (enemy.telegraphTimer === 0) {
          enemy.reloadRemaining = enemy.reloadDuration;
          const scatterAngle = rng() * Math.PI * 2;
          const scatterR = (0.25 + 0.75 * rng()) * ARTILLERY_PARAMS.scatterRadius;
          const tx = target.x + Math.cos(scatterAngle) * scatterR;
          const tz = target.z + Math.sin(scatterAngle) * scatterR;
          const ty = getHeight(tx, tz);
          result.shouldFire = true;
          result.fireKind = 'artillery';
          result.targetX = tx;
          result.targetY = ty;
          result.targetZ = tz;
          result.fireYaw = enemy.turretWorldYaw;
          result.firePitch = enemy.barrelPitch;
        }
      } else if (enemy.reloadRemaining <= 0.0001 && turretErr < 0.28) {
        enemy.telegraphTimer = ARTILLERY_PARAMS.telegraphDuration;
        result.telegraphStarted = true;
      }
    } else {
      enemy.telegraphTimer = 0;
    }

    return result;
  }

  // Standard combat tank AI
  const inRange = !target.destroyed && distToPlayer <= enemy.detectionRange;
  const clearLos =
    inRange &&
    hasLineOfSight(
      enemy.x,
      enemy.y,
      enemy.z,
      target.x,
      target.y,
      target.z,
      obstacles,
      getHeight,
      smokeClouds,
    );

  if (clearLos) {
    enemy.aiMode = 'engage';
    enemy.losMemoryTimer = ENEMY_PARAMS.losMemoryDuration;
  } else if (enemy.aiMode === 'engage') {
    const smokeBlocked =
      smokeClouds.length > 0 &&
      segmentIntersectsSmoke(enemy.x, enemy.z, target.x, target.z, smokeClouds);
    enemy.losMemoryTimer = Math.max(0, enemy.losMemoryTimer - dt * (smokeBlocked ? 3.5 : 1.0));
    if (enemy.losMemoryTimer <= 0 || target.destroyed) {
      enemy.aiMode = 'patrol';
      enemy.telegraphTimer = 0;
    }
  }

  // Decide steering goal & turret target
  const arenaGoalBound = Math.max(20, getActivePlayableRadius() - 6.5);
  let goalX = enemy.x;
  let goalZ = enemy.z;
  let maxSpeed: number = ENEMY_PARAMS.patrolSpeed;
  let desiredTurretYaw = enemy.yaw;
  let desiredBarrelPitch = 0.02;

  if (enemy.aiMode === 'patrol') {
    const wp = enemy.waypoints[enemy.waypointIndex % enemy.waypoints.length];
    goalX = wp.x;
    goalZ = wp.z;
    if (Math.hypot(goalX - enemy.x, goalZ - enemy.z) < 3.4) {
      enemy.waypointIndex = (enemy.waypointIndex + 1) % enemy.waypoints.length;
      const nextWp = enemy.waypoints[enemy.waypointIndex];
      goalX = nextWp.x;
      goalZ = nextWp.z;
    }
    desiredTurretYaw = enemy.yaw;
    desiredBarrelPitch = 0.02;
  } else {
    maxSpeed = ENEMY_PARAMS.engageSpeed;
    enemy.strafeSwitchTimer -= dt;
    if (enemy.strafeSwitchTimer <= 0) {
      enemy.strafeSign = enemy.strafeSign === 1 ? -1 : 1;
      enemy.strafeSwitchTimer = 2.8 + rng() * 1.4;
    }

    // Tactical repositioning goal: circle/strafe at preferred standoff range
    const safeDist = Math.max(1.0, distToPlayer);
    const awayX = (enemy.x - target.x) / safeDist;
    const awayZ = (enemy.z - target.z) / safeDist;
    const tangX = -awayZ * enemy.strafeSign;
    const tangZ = awayX * enemy.strafeSign;
    const strafeOffset = 10.5;
    goalX = clamp(
      target.x + awayX * enemy.preferredRange + tangX * strafeOffset,
      -arenaGoalBound,
      arenaGoalBound,
    );
    goalZ = clamp(
      target.z + awayZ * enemy.preferredRange + tangZ * strafeOffset,
      -arenaGoalBound,
      arenaGoalBound,
    );

    // Ballistic gravity compensation aim toward target
    const flightTime = safeDist / BALLISTICS_PARAMS.muzzleSpeed;
    const gravComp = 0.5 * BALLISTICS_PARAMS.gravity * flightTime * flightTime;
    const aim = aimAnglesToWorldPoint(
      enemy,
      target.x,
      target.y + 1.2 + gravComp,
      target.z,
    );
    desiredTurretYaw = aim.yaw;
    desiredBarrelPitch = aim.pitch;
  }

  // Convert (goalX, goalZ) into tank-style hull throttle + steer
  const gdx = goalX - enemy.x;
  const gdz = goalZ - enemy.z;
  const gDist = Math.hypot(gdx, gdz);
  let throttle = 0;
  let steer = 0;

  if (gDist > 1.8) {
    const desiredHullYaw = Math.atan2(-gdx, -gdz);
    const yawErr = normalizeAngle(desiredHullYaw - enemy.yaw);

    if (enemy.aiMode === 'engage' && distToPlayer < 16 && Math.abs(yawErr) > 2.0) {
      // Back out slightly if target rushes close
      const reverseYawErr = normalizeAngle(desiredHullYaw - normalizeAngle(enemy.yaw + Math.PI));
      steer = clamp(reverseYawErr * 1.6, -1, 1);
      throttle = -0.7;
    } else {
      steer = clamp(yawErr * 1.65, -1, 1);
      throttle = Math.abs(yawErr) > 0.95 ? 0.25 : enemy.aiMode === 'engage' ? 0.78 : 0.72;
    }
  }

  stepTankPhysics(
    enemy,
    { throttle, steer },
    obstacles,
    getHeight,
    dt,
    maxSpeed,
  );
  stepTurretAim(
    enemy,
    desiredTurretYaw,
    desiredBarrelPitch,
    dt,
    ENEMY_PARAMS.turretTraverseSpeed,
  );

  // Aim telegraph + firing check when engaged with live LOS
  if (enemy.aiMode === 'engage' && clearLos) {
    const turretErr = Math.abs(normalizeAngle(desiredTurretYaw - enemy.turretWorldYaw));
    if (enemy.telegraphTimer > 0) {
      enemy.telegraphTimer = Math.max(0, enemy.telegraphTimer - dt);
      if (enemy.telegraphTimer === 0) {
        enemy.reloadRemaining = enemy.reloadDuration;
        const spreadYaw = (rng() * 2 - 1) * ENEMY_PARAMS.maxYawSpread;
        const spreadPitch = (rng() * 2 - 1) * ENEMY_PARAMS.maxPitchSpread;
        result.shouldFire = true;
        result.fireKind = 'direct';
        result.fireYaw = normalizeAngle(enemy.turretWorldYaw + spreadYaw);
        result.firePitch = clamp(
          enemy.barrelPitch + spreadPitch,
          TANK_PARAMS.minBarrelPitch,
          TANK_PARAMS.maxBarrelPitch,
        );
      }
    } else if (enemy.reloadRemaining <= 0.0001 && turretErr < 0.22) {
      enemy.telegraphTimer = ENEMY_PARAMS.telegraphDuration;
      result.telegraphStarted = true;
    }
  } else {
    enemy.telegraphTimer = 0;
  }

  return result;
}

/**
 * Simple allied AI tank behavior:
 * - Paths loosely toward a flanking offset near the player's position.
 * - Acquires and fires at the nearest visible enemy within detectionRange.
 */
export function stepAllyAI(
  ally: EnemyTankState,
  player: TankState,
  enemies: readonly EnemyTankState[],
  obstacles: readonly ObstacleCollider[],
  getHeight: (x: number, z: number) => number,
  rawDt: number,
  rng: () => number = Math.random,
  smokeClouds: readonly SmokeCloudState[] = [],
): EnemyAiStepResult {
  const result: EnemyAiStepResult = {
    shouldFire: false,
    fireKind: 'direct',
    fireYaw: ally.turretWorldYaw,
    firePitch: ally.barrelPitch,
    targetX: player.x,
    targetY: player.y,
    targetZ: player.z,
    telegraphStarted: false,
  };

  if (ally.destroyed) {
    ally.forwardSpeed = 0;
    ally.angularVelocity = 0;
    return result;
  }

  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt <= 0) return result;

  if (ally.reloadRemaining > 0) {
    ally.reloadRemaining = Math.max(0, ally.reloadRemaining - dt);
  }

  // Acquire nearest live enemy within range with clear LOS
  let target: EnemyTankState | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.destroyed) continue;
    const d = Math.hypot(e.x - ally.x, e.z - ally.z);
    if (d <= ally.detectionRange && d < bestDist) {
      const los = hasLineOfSight(
        ally.x,
        ally.y,
        ally.z,
        e.x,
        e.y,
        e.z,
        obstacles,
        getHeight,
        smokeClouds,
      );
      if (los) {
        bestDist = d;
        target = e;
      }
    }
  }

  if (target) {
    ally.aiMode = 'engage';
    ally.losMemoryTimer = 2.5;
  } else if (ally.aiMode === 'engage') {
    ally.losMemoryTimer = Math.max(0, ally.losMemoryTimer - dt);
    if (ally.losMemoryTimer <= 0) {
      ally.aiMode = 'patrol';
      ally.telegraphTimer = 0;
    }
  }

  // Move loosely toward flanking offset near player
  const arenaGoalBound = Math.max(20, getActivePlayableRadius() - 6.5);
  const offX = ally.followOffsetX ?? -16;
  const offZ = ally.followOffsetZ ?? 6;
  const sinY = Math.sin(player.yaw);
  const cosY = Math.cos(player.yaw);
  const anchorX = clamp(player.x + offX * cosY + offZ * sinY, -arenaGoalBound, arenaGoalBound);
  const anchorZ = clamp(player.z - offX * sinY + offZ * cosY, -arenaGoalBound, arenaGoalBound);

  let goalX = anchorX;
  let goalZ = anchorZ;
  if (target && bestDist < 22) {
    // Keep modest spacing away from target when engaged
    const inv = 1 / Math.max(1, bestDist);
    goalX = clamp(target.x + (ally.x - target.x) * inv * 24, -arenaGoalBound, arenaGoalBound);
    goalZ = clamp(target.z + (ally.z - target.z) * inv * 24, -arenaGoalBound, arenaGoalBound);
  }

  const gdx = goalX - ally.x;
  const gdz = goalZ - ally.z;
  const gDist = Math.hypot(gdx, gdz);
  let throttle = 0;
  let steer = 0;
  if (gDist > 4.5) {
    const desiredHullYaw = Math.atan2(-gdx, -gdz);
    const yawErr = normalizeAngle(desiredHullYaw - ally.yaw);
    steer = clamp(yawErr * 1.55, -1, 1);
    throttle = Math.abs(yawErr) > 1.0 ? 0.2 : gDist > 16 ? 0.9 : 0.65;
  }

  stepTankPhysics(ally, { throttle, steer }, obstacles, getHeight, dt, 10.5);

  let desiredTurretYaw = ally.yaw;
  let desiredBarrelPitch = 0.02;
  if (target) {
    const safeDist = Math.max(1, bestDist);
    const flightTime = safeDist / BALLISTICS_PARAMS.muzzleSpeed;
    const gravComp = 0.5 * BALLISTICS_PARAMS.gravity * flightTime * flightTime;
    const aim = aimAnglesToWorldPoint(
      ally,
      target.x,
      target.y + 1.2 + gravComp,
      target.z,
    );
    desiredTurretYaw = aim.yaw;
    desiredBarrelPitch = aim.pitch;
    result.targetX = target.x;
    result.targetY = target.y;
    result.targetZ = target.z;
  }

  stepTurretAim(ally, desiredTurretYaw, desiredBarrelPitch, dt, 2.2);

  if (target) {
    const turretErr = Math.abs(normalizeAngle(desiredTurretYaw - ally.turretWorldYaw));
    if (ally.telegraphTimer > 0) {
      ally.telegraphTimer = Math.max(0, ally.telegraphTimer - dt);
      if (ally.telegraphTimer === 0) {
        ally.reloadRemaining = ally.reloadDuration;
        const spreadYaw = (rng() * 2 - 1) * 0.055;
        const spreadPitch = (rng() * 2 - 1) * 0.022;
        result.shouldFire = true;
        result.fireYaw = normalizeAngle(ally.turretWorldYaw + spreadYaw);
        result.firePitch = clamp(
          ally.barrelPitch + spreadPitch,
          TANK_PARAMS.minBarrelPitch,
          TANK_PARAMS.maxBarrelPitch,
        );
      }
    } else if (ally.reloadRemaining <= 0.0001 && turretErr < 0.24) {
      ally.telegraphTimer = 0.35;
      result.telegraphStarted = true;
    }
  } else {
    ally.telegraphTimer = 0;
  }

  return result;
}

function intersectSegmentTankOBB(
  prevX: number,
  prevY: number,
  prevZ: number,
  curX: number,
  curY: number,
  curZ: number,
  t: TankState,
  velX: number,
  velZ: number,
): { hit: boolean; x: number; y: number; z: number; arc: ArmorArc } {
  const fwdX = -Math.sin(t.yaw);
  const fwdZ = -Math.cos(t.yaw);
  const rightX = Math.cos(t.yaw);
  const rightZ = -Math.sin(t.yaw);

  const p0x = prevX - t.x;
  const p0z = prevZ - t.z;
  const p1x = curX - t.x;
  const p1z = curZ - t.z;

  const r0 = p0x * rightX + p0z * rightZ;
  const f0 = p0x * fwdX + p0z * fwdZ;
  const y0 = prevY - t.y;

  const r1 = p1x * rightX + p1z * rightZ;
  const f1 = p1x * fwdX + p1z * fwdZ;
  const y1 = curY - t.y;

  const dr = r1 - r0;
  const df = f1 - f0;
  const dy = y1 - y0;

  const slab = {
    uMin: 0,
    uMax: 1,
    enterAxis: 'none' as 'r' | 'f' | 'y' | 'none',
  };

  const clipAxis = (
    p0: number,
    dp: number,
    minB: number,
    maxB: number,
    axis: 'r' | 'f' | 'y',
  ): boolean => {
    if (Math.abs(dp) < 1e-8) {
      return p0 >= minB && p0 <= maxB;
    }
    let t1 = (minB - p0) / dp;
    let t2 = (maxB - p0) / dp;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > slab.uMin) {
      slab.uMin = t1;
      slab.enterAxis = axis;
    }
    if (t2 < slab.uMax) {
      slab.uMax = t2;
    }
    return slab.uMin <= slab.uMax;
  };

  if (!clipAxis(r0, dr, -t.halfWidth, t.halfWidth, 'r')) {
    return { hit: false, x: curX, y: curY, z: curZ, arc: 'front' };
  }
  if (!clipAxis(f0, df, -t.halfLength, t.halfLength, 'f')) {
    return { hit: false, x: curX, y: curY, z: curZ, arc: 'front' };
  }
  if (!clipAxis(y0, dy, -0.25, t.height, 'y')) {
    return { hit: false, x: curX, y: curY, z: curZ, arc: 'front' };
  }

  const u = clamp(slab.uMin, 0, 1);
  const hitX = prevX + (curX - prevX) * u;
  const hitY = prevY + (curY - prevY) * u;
  const hitZ = prevZ + (curZ - prevZ) * u;

  let arc: ArmorArc;
  if (slab.enterAxis === 'f') {
    const fHit = f0 + df * u;
    arc = fHit >= 0 ? 'front' : 'rear';
  } else if (slab.enterAxis === 'r') {
    arc = 'side';
  } else {
    arc = classifyArmorHitArc(t.yaw, hitX - t.x, hitZ - t.z, -velX, -velZ);
  }

  return { hit: true, x: hitX, y: hitY, z: hitZ, arc };
}

export interface CoverDamageResult {
  damaged: boolean;
  justDestroyed: boolean;
  coverId?: string;
  coverKind?: CoverKind;
  hp: number;
  maxHp: number;
}

/**
 * Applies damage to a destructible cover obstacle. If the collider shares an `id`
 * with sibling colliders (such as a multi-circle concrete wall), HP and destroyed
 * state update in lockstep across the whole cover object.
 */
export function damageObstacle(
  obstacles: ObstacleCollider[],
  index: number,
  rawDamage: number,
): CoverDamageResult {
  const obs = obstacles[index];
  if (!obs || obs.destroyed || obs.maxHp === undefined || obs.maxHp <= 0) {
    return {
      damaged: false,
      justDestroyed: false,
      hp: obs?.hp ?? 0,
      maxHp: obs?.maxHp ?? 0,
    };
  }
  const damage = Math.max(0, Math.round(rawDamage));
  if (damage <= 0) {
    return {
      damaged: false,
      justDestroyed: false,
      coverId: obs.id,
      coverKind: obs.kind,
      hp: obs.hp ?? obs.maxHp,
      maxHp: obs.maxHp,
    };
  }
  const prevHp = obs.hp ?? obs.maxHp;
  const nextHp = Math.max(0, prevHp - damage);
  const justDestroyed = prevHp > 0 && nextHp === 0;

  if (obs.id) {
    for (let i = 0; i < obstacles.length; i++) {
      const sibling = obstacles[i];
      if (sibling.id === obs.id) {
        sibling.hp = nextHp;
        if (justDestroyed) sibling.destroyed = true;
      }
    }
  } else {
    obs.hp = nextHp;
    if (justDestroyed) obs.destroyed = true;
  }

  return {
    damaged: true,
    justDestroyed,
    coverId: obs.id,
    coverKind: obs.kind,
    hp: nextHp,
    maxHp: obs.maxHp,
  };
}

function applyArtillerySplashToCover(
  s: ShellState,
  impactX: number,
  impactY: number,
  impactZ: number,
  obstacles: ObstacleCollider[],
  getHeight: (x: number, z: number) => number,
  outImpacts: ShellImpact[],
  excludeCoverId?: string,
): void {
  if (s.shellKind !== 'artillery' || s.splashRadius <= 0 || s.splashMaxDamage <= 0) {
    return;
  }
  const hitIds = new Set<string>();
  if (excludeCoverId) hitIds.add(excludeCoverId);

  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (obs.destroyed || obs.maxHp === undefined || obs.maxHp <= 0) continue;
    if (obs.id && hitIds.has(obs.id)) continue;

    const dist = Math.max(0, Math.hypot(obs.x - impactX, obs.z - impactZ) - obs.radius);
    if (dist > s.splashRadius) continue;
    const baseY = getHeight(obs.x, obs.z);
    if (Math.abs(baseY - impactY) > 5.0) continue;

    const falloff = 1 - dist / s.splashRadius;
    const dmg = Math.max(10, Math.round(s.splashMaxDamage * 0.9 * falloff));
    const res = damageObstacle(obstacles, i, dmg);
    if (res.damaged) {
      if (obs.id) hitIds.add(obs.id);
      outImpacts.push({
        x: obs.x,
        y: baseY + (obs.height ?? 2.2) * 0.55,
        z: obs.z,
        hitType: 'obstacle',
        shellKind: 'artillery',
        isSplash: true,
        damage: dmg,
        coverId: res.coverId,
        coverKind: res.coverKind,
        coverHp: res.hp,
        coverMaxHp: res.maxHp,
        coverDestroyed: res.justDestroyed,
      });
    }
  }
}

function applyArtillerySplashIfExposed(
  s: ShellState,
  impactX: number,
  impactY: number,
  impactZ: number,
  obstacles: readonly ObstacleCollider[],
  getHeight: (x: number, z: number) => number,
  outImpacts: ShellImpact[],
  player?: TankState,
): void {
  if (s.shellKind !== 'artillery' || !player || player.destroyed || s.splashRadius <= 0) {
    return;
  }
  const dist = Math.hypot(player.x - impactX, player.z - impactZ);
  if (dist > s.splashRadius || Math.abs(player.y - impactY) > 4.2) {
    return;
  }
  if (
    !hasBlastLineOfSight(
      impactX,
      impactY,
      impactZ,
      player.x,
      player.y,
      player.z,
      obstacles,
      getHeight,
    )
  ) {
    return;
  }
  const falloff = 1 - dist / s.splashRadius;
  const damage = Math.max(4, Math.round(s.splashMaxDamage * falloff));
  const arc = classifyArmorHitArc(
    player.yaw,
    impactX - player.x,
    impactZ - player.z,
  );
  const prevHp = player.hp;
  player.hp = Math.max(0, player.hp - damage);
  const justDestroyed = prevHp > 0 && player.hp === 0;
  if (justDestroyed) {
    player.destroyed = true;
  }
  player.hitFlashTimer = 0.22;
  player.lastHitArc = arc;
  player.lastHitDamage = damage;
  player.hitCalloutTimer = 1.9;
  outImpacts.push({
    x: player.x,
    y: player.y + 1.0,
    z: player.z,
    hitType: 'player',
    shellKind: 'artillery',
    isSplash: true,
    targetId: 'player',
    hitArc: arc,
    damage,
    justDestroyed,
  });
}

/**
 * Steps all active shells with gravity drop and swept segment checks against
 * enemy tanks, the player tank, terrain heightfield, and obstacle colliders.
 */
export function stepShells(
  pool: ShellState[],
  obstacles: ObstacleCollider[],
  getHeight: (x: number, z: number) => number,
  rawDt: number,
  outImpacts: ShellImpact[] = [],
  enemies: EnemyTankState[] = [],
  player?: TankState,
  allies: EnemyTankState[] = [],
): ShellImpact[] {
  outImpacts.length = 0;
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt <= 0) return outImpacts;

  const subSteps = 3;
  const subDt = dt / subSteps;

  for (let i = 0; i < pool.length; i++) {
    const s = pool[i];
    if (!s.active) continue;

    s.age += dt;
    if (s.age >= s.maxAge) {
      s.active = false;
      continue;
    }

    const baseDamage = s.damage > 0 ? s.damage : ARMOR_PARAMS.shellBaseDamage;

    for (let step = 0; step < subSteps; step++) {
      const prevX = s.x;
      const prevY = s.y;
      const prevZ = s.z;

      s.vy -= BALLISTICS_PARAMS.gravity * subDt;
      s.x += s.vx * subDt;
      s.y += s.vy * subDt;
      s.z += s.vz * subDt;

      // 1A. Player & Ally shells check enemy tanks (no friendly fire)
      if (s.owner === 'player' || s.owner === 'ally') {
        let hitEnemy = false;
        for (let eIdx = 0; eIdx < enemies.length; eIdx++) {
          const enemy = enemies[eIdx];
          const res = intersectSegmentTankOBB(
            prevX,
            prevY,
            prevZ,
            s.x,
            s.y,
            s.z,
            enemy,
            s.vx,
            s.vz,
          );
          if (res.hit) {
            s.active = false;
            if (!enemy.destroyed) {
              const damage = computeDirectionalDamage(res.arc, baseDamage);
              const prevHp = enemy.hp;
              enemy.hp = Math.max(0, enemy.hp - damage);
              const justDestroyed = prevHp > 0 && enemy.hp === 0;
              if (justDestroyed) {
                enemy.destroyed = true;
              }
              enemy.hitFlashTimer = 0.14;
              enemy.lastHitArc = res.arc;
              enemy.lastHitDamage = damage;
              enemy.hitCalloutTimer = justDestroyed ? 2.4 : 1.75;
              // Wake patrol enemy immediately if struck from range
              if (!justDestroyed && enemy.aiMode === 'patrol') {
                enemy.aiMode = 'engage';
                enemy.losMemoryTimer = ENEMY_PARAMS.losMemoryDuration;
              }
              outImpacts.push({
                x: res.x,
                y: res.y,
                z: res.z,
                hitType: 'enemy',
                sourceOwner: s.owner,
                shellKind: s.shellKind,
                targetId: enemy.id,
                hitArc: res.arc,
                damage,
                justDestroyed,
              });
            } else {
              outImpacts.push({
                x: res.x,
                y: res.y,
                z: res.z,
                hitType: 'obstacle',
                shellKind: s.shellKind,
                targetId: enemy.id,
                damage: 0,
                justDestroyed: false,
              });
            }
            hitEnemy = true;
            break;
          }
        }
        if (hitEnemy) break;
      } else {
        // 1B. Enemy shells check player tank and allied tanks
        let hitFriendly = false;
        if (player && !player.destroyed) {
          const res = intersectSegmentTankOBB(
            prevX,
            prevY,
            prevZ,
            s.x,
            s.y,
            s.z,
            player,
            s.vx,
            s.vz,
          );
          if (res.hit) {
            s.active = false;
            const damage = computeDirectionalDamage(res.arc, baseDamage);
            const prevHp = player.hp;
            player.hp = Math.max(0, player.hp - damage);
            const justDestroyed = prevHp > 0 && player.hp === 0;
            if (justDestroyed) {
              player.destroyed = true;
            }
            player.hitFlashTimer = 0.2;
            player.lastHitArc = res.arc;
            player.lastHitDamage = damage;
            player.hitCalloutTimer = 1.9;
            outImpacts.push({
              x: res.x,
              y: res.y,
              z: res.z,
              hitType: 'player',
              shellKind: s.shellKind,
              targetId: 'player',
              hitArc: res.arc,
              damage,
              justDestroyed,
            });
            hitFriendly = true;
          }
        }
        if (!hitFriendly && allies.length > 0) {
          for (let aIdx = 0; aIdx < allies.length; aIdx++) {
            const ally = allies[aIdx];
            if (ally.destroyed) continue;
            const res = intersectSegmentTankOBB(
              prevX,
              prevY,
              prevZ,
              s.x,
              s.y,
              s.z,
              ally,
              s.vx,
              s.vz,
            );
            if (res.hit) {
              s.active = false;
              const damage = computeDirectionalDamage(res.arc, baseDamage);
              const prevHp = ally.hp;
              ally.hp = Math.max(0, ally.hp - damage);
              const justDestroyed = prevHp > 0 && ally.hp === 0;
              if (justDestroyed) {
                ally.destroyed = true;
              }
              ally.hitFlashTimer = 0.14;
              ally.lastHitArc = res.arc;
              ally.lastHitDamage = damage;
              ally.hitCalloutTimer = justDestroyed ? 2.4 : 1.5;
              outImpacts.push({
                x: res.x,
                y: res.y,
                z: res.z,
                hitType: 'ally',
                shellKind: s.shellKind,
                targetId: ally.id,
                hitArc: res.arc,
                damage,
                justDestroyed,
              });
              hitFriendly = true;
              break;
            }
          }
        }
        if (hitFriendly) break;
      }

      // 2. Check obstacle collision (bunkers, walls, boulders)
      let hitObstacle = false;
      for (let k = 0; k < obstacles.length; k++) {
        const obs = obstacles[k];
        if (obs.destroyed) continue;
        const dx = s.x - obs.x;
        const dz = s.z - obs.z;
        if (dx * dx + dz * dz <= obs.radius * obs.radius) {
          const baseY = getHeight(obs.x, obs.z);
          const topY = baseY + (obs.height ?? 2.6);
          if (s.y <= topY && s.y >= baseY - 1.0) {
            s.active = false;
            const coverDmg =
              s.shellKind === 'artillery'
                ? Math.max(baseDamage, Math.round(s.splashMaxDamage * 0.95))
                : baseDamage;
            const dmgRes = damageObstacle(obstacles, k, coverDmg);
            outImpacts.push({
              x: s.x,
              y: s.y,
              z: s.z,
              hitType: 'obstacle',
              shellKind: s.shellKind,
              damage: dmgRes.damaged ? coverDmg : 0,
              coverId: dmgRes.coverId,
              coverKind: dmgRes.coverKind,
              coverHp: dmgRes.hp,
              coverMaxHp: dmgRes.maxHp,
              coverDestroyed: dmgRes.justDestroyed,
            });
            applyArtillerySplashIfExposed(
              s,
              s.x,
              s.y,
              s.z,
              obstacles,
              getHeight,
              outImpacts,
              player,
            );
            applyArtillerySplashToCover(
              s,
              s.x,
              s.y,
              s.z,
              obstacles,
              getHeight,
              outImpacts,
              dmgRes.coverId,
            );
            hitObstacle = true;
            break;
          }
        }
      }
      if (hitObstacle) break;

      // 3. Check terrain impact
      const groundY = getHeight(s.x, s.z);
      if (s.y <= groundY) {
        s.active = false;
        outImpacts.push({
          x: s.x,
          y: groundY,
          z: s.z,
          hitType: 'terrain',
          shellKind: s.shellKind,
        });
        applyArtillerySplashIfExposed(
          s,
          s.x,
          groundY,
          s.z,
          obstacles,
          getHeight,
          outImpacts,
          player,
        );
        applyArtillerySplashToCover(
          s,
          s.x,
          groundY,
          s.z,
          obstacles,
          getHeight,
          outImpacts,
        );
        break;
      }
    }
  }

  return outImpacts;
}

export interface RadarBlip {
  id: string;
  unitType: EnemyUnitType;
  isHvt: boolean;
  nx: number; // Normalized [-1..1] right (+X) relative to reference heading
  ny: number; // Normalized [-1..1] down (+Y = behind, -Y = ahead)
  distance: number;
  clamped: boolean;
  aiMode: 'patrol' | 'engage';
  telegraphing: boolean;
  destroyed: boolean;
}

export const RADAR_PARAMS = {
  maxRange: 75, // meters to outer radar ring
} as const;

/**
 * Projects enemy positions into radar space centered on the player tank and
 * oriented to `referenceYaw` (typically turretWorldYaw so up = aim direction).
 * Distant live enemies beyond `maxRange` are clamped onto the outer perimeter ring.
 */
export function computeRadarBlips(
  playerX: number,
  playerZ: number,
  referenceYaw: number,
  enemies: readonly EnemyTankState[],
  maxRange: number = RADAR_PARAMS.maxRange,
  out: RadarBlip[] = [],
): RadarBlip[] {
  // Forward in world = (-sin(yaw), -cos(yaw)); Right in world = (cos(yaw), -sin(yaw))
  const sinY = Math.sin(referenceYaw);
  const cosY = Math.cos(referenceYaw);
  const fwdX = -sinY;
  const fwdZ = -cosY;
  const rightX = cosY;
  const rightZ = -sinY;

  out.length = enemies.length;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    const dx = e.x - playerX;
    const dz = e.z - playerZ;
    const dist = Math.hypot(dx, dz);

    // Local right & forward distances in meters
    const localRight = dx * rightX + dz * rightZ;
    const localFwd = dx * fwdX + dz * fwdZ;

    const clamped = dist > maxRange;
    const scale = clamped ? 1 / dist : 1 / maxRange;

    // Screen-up (-Y) corresponds to +localFwd
    const nx = localRight * scale;
    const ny = -localFwd * scale;

    out[i] = {
      id: e.id,
      unitType: e.unitType,
      isHvt: Boolean(e.isHvt),
      nx,
      ny,
      distance: dist,
      clamped,
      aiMode: e.aiMode,
      telegraphing: e.telegraphTimer > 0 && !e.destroyed,
      destroyed: e.destroyed,
    };
  }
  return out;
}

export const HIT_MARKER_PARAMS = {
  durationSec: 0.42,
  fadeExponent: 1.35,
} as const;

export interface DirectionalHitMarkerState {
  active: boolean;
  angleDeg: number;
  opacity: number;
}

/**
 * Computes screen-space angle (0° = straight ahead/up, +90° = right, ±180° = behind, -90° = left)
 * and fade opacity for a brief directional hit-marker flash pointing from the player toward
 * an enemy impact relative to the camera's horizontal forward direction.
 */
export function computeDirectionalHitMarker(
  playerX: number,
  playerZ: number,
  camFwdX: number,
  camFwdZ: number,
  impactX: number,
  impactZ: number,
  remainingSec: number,
  maxDurationSec: number = HIT_MARKER_PARAMS.durationSec,
): DirectionalHitMarkerState {
  if (remainingSec <= 0.001 || maxDurationSec <= 0.001) {
    return { active: false, angleDeg: 0, opacity: 0 };
  }

  const fwdLen = Math.hypot(camFwdX, camFwdZ);
  const fx = fwdLen > 1e-5 ? camFwdX / fwdLen : 0;
  const fz = fwdLen > 1e-5 ? camFwdZ / fwdLen : -1;
  // Right = fwd x worldUp in Three.js XZ plane -> (-fz, fx)
  const rx = -fz;
  const rz = fx;

  const dx = impactX - playerX;
  const dz = impactZ - playerZ;
  const localFwd = dx * fx + dz * fz;
  const localRight = dx * rx + dz * rz;
  const angleDeg =
    Math.hypot(localRight, localFwd) > 1e-5
      ? Math.atan2(localRight, localFwd) * (180 / Math.PI)
      : 0;

  const ratio = Math.min(1, Math.max(0, remainingSec / maxDurationSec));
  const opacity = Math.pow(ratio, HIT_MARKER_PARAMS.fadeExponent);
  return { active: true, angleDeg, opacity };
}

