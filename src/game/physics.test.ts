import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRATERS,
  groundHeightAt,
  groundNormalAt,
  craterMaskAt,
} from './terrain';
import {
  createInitialCameraState,
  createInitialTankState,
  stepChaseCamera,
  stepTankPhysics,
  tankHeadingDegrees,
  TANK_PARAMS,
} from './physics';

test('terrain heightfield produces craters and gentle spawn basin', () => {
  const spawnH = groundHeightAt(0, 0);
  const nearSpawnH = groundHeightAt(2, -2);
  assert.ok(Math.abs(spawnH - nearSpawnH) < 0.6, 'spawn basin should be gently graded');

  const firstCrater = CRATERS[0];
  const centerH = groundHeightAt(firstCrater.x, firstCrater.z);
  const rimH = groundHeightAt(firstCrater.x + firstCrater.radius * 0.85, firstCrater.z);
  assert.ok(centerH < rimH, 'crater center must be depressed relative to its rim');
  assert.ok(craterMaskAt(firstCrater.x, firstCrater.z) > 0.8, 'crater mask should peak at crater center');

  const normal = groundNormalAt(0, 0);
  const mag = Math.hypot(normal.x, normal.y, normal.z);
  assert.ok(Math.abs(mag - 1) < 1e-4 && normal.y > 0.8, 'ground normal should be normalized and upward');
});

test('tank accelerates forward with W and coasts with momentum instead of stopping instantly', () => {
  const flatGround = () => 0;
  const tank = createInitialTankState(flatGround);

  // Hold throttle forward for 0.5s (10 steps at 0.05s)
  for (let i = 0; i < 10; i++) {
    stepTankPhysics(tank, { throttle: 1, steer: 0 }, [], flatGround, 0.05);
  }
  assert.ok(tank.forwardSpeed > 5, 'tank should accelerate forward');
  assert.ok(tank.z < -1, 'tank facing -Z should move in -Z direction');

  const speedAtRelease = tank.forwardSpeed;
  // Release throttle for 0.1s: tank must still have significant forward momentum
  stepTankPhysics(tank, { throttle: 0, steer: 0 }, [], flatGround, 0.05);
  stepTankPhysics(tank, { throttle: 0, steer: 0 }, [], flatGround, 0.05);
  assert.ok(tank.forwardSpeed > speedAtRelease * 0.5 && tank.forwardSpeed < speedAtRelease,
    'tank should coast smoothly with inertia after releasing throttle');

  // Coast long enough to come to rest
  for (let i = 0; i < 80; i++) {
    stepTankPhysics(tank, { throttle: 0, steer: 0 }, [], flatGround, 0.05);
  }
  assert.equal(tank.forwardSpeed, 0, 'tank should settle cleanly to 0 speed');
});

test('tank reverses with S and turns hull tank-style with A/D', () => {
  const flatGround = () => 0;
  const tank = createInitialTankState(flatGround);

  for (let i = 0; i < 12; i++) {
    stepTankPhysics(tank, { throttle: -1, steer: 0 }, [], flatGround, 0.05);
  }
  assert.ok(tank.forwardSpeed < -3, 'tank should reverse with negative throttle');
  assert.ok(tank.z > 0.5, 'tank reversing from -Z facing should move toward +Z');

  // Turn left (A -> steer = +1)
  const yawBefore = tank.yaw;
  for (let i = 0; i < 10; i++) {
    stepTankPhysics(tank, { throttle: 0, steer: 1 }, [], flatGround, 0.05);
  }
  assert.ok(tank.yaw > yawBefore + 0.3, 'turning left increases yaw around +Y');
  assert.ok(tank.angularVelocity > 0.5, 'angular velocity builds with inertia');
});

test('tank slides cleanly out of obstacle collisions and stays inside arena', () => {
  const flatGround = () => 0;
  const tank = createInitialTankState(flatGround);
  const obstacle = [{ x: 0, z: -5, radius: 2.0 }];

  for (let i = 0; i < 30; i++) {
    stepTankPhysics(tank, { throttle: 1, steer: 0 }, obstacle, flatGround, 0.05);
  }

  const distToObstacle = Math.hypot(tank.x - obstacle[0].x, tank.z - obstacle[0].z);
  assert.ok(
    distToObstacle >= TANK_PARAMS.collisionRadius + obstacle[0].radius - 0.05,
    'tank must not penetrate obstacle collider',
  );
});

test('chase camera follows tank position and hull rotation behind and above', () => {
  const tank = createInitialTankState(groundHeightAt);
  const cam = createInitialCameraState(tank);

  // Initially behind tank (+Z) and above
  assert.ok(cam.z > tank.z + 8, 'camera starts behind tank');
  assert.ok(cam.y > tank.y + 3, 'camera starts above tank');

  // Rotate tank 90 degrees left (yaw = +PI/2, facing -X) and drive forward
  for (let i = 0; i < 40; i++) {
    stepTankPhysics(tank, { throttle: 1, steer: i < 20 ? 1 : 0 }, [], groundHeightAt, 0.05);
    stepChaseCamera(cam, tank, groundHeightAt, 0.05);
  }

  // Camera should be behind tank along its new heading and above terrain
  const fwdX = -Math.sin(tank.yaw);
  const fwdZ = -Math.cos(tank.yaw);
  const toTankX = tank.x - cam.x;
  const toTankZ = tank.z - cam.z;
  const dot = toTankX * fwdX + toTankZ * fwdZ;
  assert.ok(dot > 5, 'camera must remain behind the tank relative to its rotated hull heading');
  assert.ok(cam.y > groundHeightAt(cam.x, cam.z) + 1.0, 'camera must stay above terrain');
  assert.ok(tankHeadingDegrees(0) === 0 && tankHeadingDegrees(-Math.PI / 2) === 90);
});
