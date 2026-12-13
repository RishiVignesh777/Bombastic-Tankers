import { ARENA_PLAYABLE_RADIUS } from './terrain';

export interface TankControlInput {
  throttle: number; // -1 (reverse) .. 0 .. +1 (forward)
  steer: number; // -1 (turn right / D) .. 0 .. +1 (turn left / A)
}

export interface ObstacleCollider {
  x: number;
  z: number;
  radius: number;
  height?: number;
}

export type CameraMode = 'chase' | 'gunner';

export interface ReloadState {
  duration: number;
  remaining: number;
}

export interface ShellState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
}

export interface ShellImpact {
  x: number;
  y: number;
  z: number;
  hitType: 'terrain' | 'obstacle';
}

export interface TankState {
  x: number;
  y: number;
  z: number;
  yaw: number; // Hull radians around +Y; yaw=0 faces -Z
  turretWorldYaw: number; // Independent turret world yaw (radians around +Y)
  barrelPitch: number; // Barrel elevation (radians, + = up, - = down)
  forwardSpeed: number; // m/s along hull forward
  angularVelocity: number; // rad/s around +Y
  pitch: number; // Smoothed visual hull pitch (radians)
  roll: number; // Smoothed visual hull roll (radians)
  trackDistance: number; // Cumulative wheel/tread travel distance (m)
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

export function createInitialTankState(getHeight: (x: number, z: number) => number): TankState {
  return {
    x: 0,
    y: getHeight(0, 0),
    z: 0,
    yaw: 0,
    turretWorldYaw: 0,
    barrelPitch: 0.03,
    forwardSpeed: 0,
    angularVelocity: 0,
    pitch: 0,
    roll: 0,
    trackDistance: 0,
  };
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
): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt <= 0) return;

  const maxYawStep = TANK_PARAMS.turretTraverseSpeed * dt;
  state.turretWorldYaw = moveTowardAngle(state.turretWorldYaw, targetWorldYaw, maxYawStep);

  const clampedPitch = clamp(
    targetBarrelPitch,
    TANK_PARAMS.minBarrelPitch,
    TANK_PARAMS.maxBarrelPitch,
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
): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt <= 0) return;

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
      state.forwardSpeed += throttle * TANK_PARAMS.forwardAccel * dt;
    } else {
      state.forwardSpeed += throttle * TANK_PARAMS.reverseAccel * dt;
    }
    state.forwardSpeed = clamp(
      state.forwardSpeed,
      TANK_PARAMS.maxReverseSpeed,
      TANK_PARAMS.maxForwardSpeed,
    );
  } else {
    state.forwardSpeed *= Math.exp(-TANK_PARAMS.coastDrag * dt);
    if (Math.abs(state.forwardSpeed) < 0.02) {
      state.forwardSpeed = 0;
    }
  }

  // 2. Angular velocity (tank-style hull rotation with rotational inertia)
  if (Math.abs(steer) > 0.01) {
    const targetAngular = steer * TANK_PARAMS.maxTurnRate;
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
  const limit = TANK_PARAMS.arenaLimit;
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
): boolean {
  const len = Math.hypot(dirX, dirY, dirZ);
  if (len < 1e-6) return false;
  const inv = 1 / len;
  for (let i = 0; i < pool.length; i++) {
    const s = pool[i];
    if (!s.active) {
      s.active = true;
      s.x = muzzleX;
      s.y = muzzleY;
      s.z = muzzleZ;
      s.vx = dirX * inv * speed;
      s.vy = dirY * inv * speed;
      s.vz = dirZ * inv * speed;
      s.age = 0;
      s.maxAge = BALLISTICS_PARAMS.maxFlightTime;
      return true;
    }
  }
  return false;
}

/**
 * Steps all active shells with gravity drop and swept segment checks against
 * terrain heightfield and obstacle colliders. Returns any impacts this frame.
 */
export function stepShells(
  pool: ShellState[],
  obstacles: readonly ObstacleCollider[],
  getHeight: (x: number, z: number) => number,
  rawDt: number,
  outImpacts: ShellImpact[] = [],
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

    for (let step = 0; step < subSteps; step++) {
      s.vy -= BALLISTICS_PARAMS.gravity * subDt;
      s.x += s.vx * subDt;
      s.y += s.vy * subDt;
      s.z += s.vz * subDt;

      // 1. Check obstacle collision (bunkers, walls, boulders)
      let hitObstacle = false;
      for (let k = 0; k < obstacles.length; k++) {
        const obs = obstacles[k];
        const dx = s.x - obs.x;
        const dz = s.z - obs.z;
        if (dx * dx + dz * dz <= obs.radius * obs.radius) {
          const baseY = getHeight(obs.x, obs.z);
          const topY = baseY + (obs.height ?? 2.6);
          if (s.y <= topY && s.y >= baseY - 1.0) {
            s.active = false;
            outImpacts.push({ x: s.x, y: s.y, z: s.z, hitType: 'obstacle' });
            hitObstacle = true;
            break;
          }
        }
      }
      if (hitObstacle) break;

      // 2. Check terrain impact
      const groundY = getHeight(s.x, s.z);
      if (s.y <= groundY) {
        s.active = false;
        outImpacts.push({ x: s.x, y: groundY, z: s.z, hitType: 'terrain' });
        break;
      }
    }
  }

  return outImpacts;
}
