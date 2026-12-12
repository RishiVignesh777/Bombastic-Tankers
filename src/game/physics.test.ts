import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRATERS,
  groundHeightAt,
  groundNormalAt,
  craterMaskAt,
} from './terrain';
import {
  CAMERA_PARAMS,
  TANK_PARAMS,
  aimAnglesToWorldPoint,
  createInitialCameraState,
  createInitialTankState,
  stepChaseCamera,
  stepGunnerCamera,
  stepTankPhysics,
  stepTurretAim,
  tankHeadingDegrees,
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

  for (let i = 0; i < 10; i++) {
    stepTankPhysics(tank, { throttle: 1, steer: 0 }, [], flatGround, 0.05);
  }
  assert.ok(tank.forwardSpeed > 5, 'tank should accelerate forward');
  assert.ok(tank.z < -1, 'tank facing -Z should move in -Z direction');

  const speedAtRelease = tank.forwardSpeed;
  stepTankPhysics(tank, { throttle: 0, steer: 0 }, [], flatGround, 0.05);
  stepTankPhysics(tank, { throttle: 0, steer: 0 }, [], flatGround, 0.05);
  assert.ok(
    tank.forwardSpeed > speedAtRelease * 0.5 && tank.forwardSpeed < speedAtRelease,
    'tank should coast smoothly with inertia after releasing throttle',
  );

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

  assert.ok(cam.z > tank.z + 8, 'camera starts behind tank');
  assert.ok(cam.y > tank.y + 3, 'camera starts above tank');

  for (let i = 0; i < 40; i++) {
    stepTankPhysics(tank, { throttle: 1, steer: i < 20 ? 1 : 0 }, [], groundHeightAt, 0.05);
    stepChaseCamera(cam, tank, groundHeightAt, 0.05);
  }

  const fwdX = -Math.sin(tank.yaw);
  const fwdZ = -Math.cos(tank.yaw);
  const toTankX = tank.x - cam.x;
  const toTankZ = tank.z - cam.z;
  const dot = toTankX * fwdX + toTankZ * fwdZ;
  assert.ok(dot > 5, 'camera must remain behind the tank relative to its rotated hull heading');
  assert.ok(cam.y > groundHeightAt(cam.x, cam.z) + 1.0, 'camera must stay above terrain');
  assert.ok(tankHeadingDegrees(0) === 0 && tankHeadingDegrees(-Math.PI / 2) === 90);
});

test('independent turret tracks world target regardless of hull rotation', () => {
  const flatGround = () => 0;
  const tank = createInitialTankState(flatGround);

  // Target due East (+X = 50, Z = 0): world yaw should be -PI/2
  const aim = aimAnglesToWorldPoint(tank, 50, 2, 0);
  assert.ok(Math.abs(aim.yaw - -Math.PI / 2) < 0.01, 'aiming East yields yaw = -PI/2');

  // Rotate hull left (+Y) while aiming turret East
  for (let i = 0; i < 25; i++) {
    stepTankPhysics(tank, { throttle: 0, steer: 1 }, [], flatGround, 0.05);
    stepTurretAim(tank, aim.yaw, aim.pitch, 0.05);
  }

  assert.ok(tank.yaw > 0.7, 'hull rotated significantly left');
  assert.ok(
    Math.abs(tank.turretWorldYaw - -Math.PI / 2) < 0.05,
    'turret world yaw remains locked onto East target independently of hull yaw',
  );
  assert.ok(
    tank.barrelPitch >= TANK_PARAMS.minBarrelPitch && tank.barrelPitch <= TANK_PARAMS.maxBarrelPitch,
    'barrel pitch stays within mechanical elevation limits',
  );
});

test('gunner sight camera zooms FOV and aligns with barrel pose', () => {
  const tank = createInitialTankState(groundHeightAt);
  const cam = createInitialCameraState(tank);
  assert.equal(cam.fov, CAMERA_PARAMS.chaseFov);

  for (let i = 0; i < 30; i++) {
    stepGunnerCamera(cam, 0.3, 2.0, -1.8, 0, 1.6, -100, 0.05);
  }
  assert.ok(cam.fov < 26, 'gunner camera smoothly zooms to narrow gunner FOV');
  assert.ok(cam.z < 0 && cam.lookZ < -50, 'gunner camera aligns downrange along barrel');
});
