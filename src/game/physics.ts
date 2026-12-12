import { ARENA_PLAYABLE_RADIUS } from './terrain';

export interface TankControlInput {
  throttle: number; // -1 (reverse) .. 0 .. +1 (forward)
  steer: number; // -1 (turn right / D) .. 0 .. +1 (turn left / A)
}

export interface ObstacleCollider {
  x: number;
  z: number;
  radius: number;
}

export interface TankState {
  x: number;
  y: number;
  z: number;
  yaw: number; // Radians around +Y; yaw=0 faces -Z
  forwardSpeed: number; // m/s along hull forward
  angularVelocity: number; // rad/s around +Y
  pitch: number; // Smoothed visual pitch (radians)
  roll: number; // Smoothed visual roll (radians)
  trackDistance: number; // Cumulative wheel/tread travel distance (m)
}

export interface ChaseCameraState {
  x: number;
  y: number;
  z: number;
  lookX: number;
  lookY: number;
  lookZ: number;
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
} as const;

export function createInitialTankState(getHeight: (x: number, z: number) => number): TankState {
  return {
    x: 0,
    y: getHeight(0, 0),
    z: 0,
    yaw: 0,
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
  };
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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

  state.yaw += state.angularVelocity * dt;
  // Keep yaw bounded in [-PI, PI] for clean heading readouts
  if (state.yaw > Math.PI) state.yaw -= Math.PI * 2;
  if (state.yaw < -Math.PI) state.yaw += Math.PI * 2;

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

  // Positive pitch tilts nose up (+X rotation when facing -Z)
  const targetPitch = Math.atan2(frontAvg - rearAvg, hl * 2);
  // Positive roll tilts left side down / right side up (around local -Z / +Z)
  const targetRoll = Math.atan2(leftAvg - rightAvg, hw * 2);

  state.pitch = damp(state.pitch, clamp(targetPitch, -0.45, 0.45), 11.0, dt);
  state.roll = damp(state.roll, clamp(targetRoll, -0.45, 0.45), 11.0, dt);
}

/**
 * Updates the third-person chase camera behind and above the tank,
 * smoothly damping position and look target while preventing ground clipping.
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
}

/**
 * Returns compass heading in degrees [0..359], where 0 is North (-Z) and 90 is East (+X).
 */
export function tankHeadingDegrees(yaw: number): number {
  // Forward is (-sin(yaw), -cos(yaw)); clockwise from North (-Z) is -yaw
  const deg = ((-yaw * 180) / Math.PI) % 360;
  return Math.round((deg + 360) % 360) % 360;
}
