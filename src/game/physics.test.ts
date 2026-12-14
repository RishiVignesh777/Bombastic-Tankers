import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRATERS,
  groundHeightAt,
  groundNormalAt,
  craterMaskAt,
} from './terrain';
import {
  ARMOR_PARAMS,
  BALLISTICS_PARAMS,
  CAMERA_PARAMS,
  ShellImpact,
  ShellState,
  TANK_PARAMS,
  aimAnglesToWorldPoint,
  applyArmoredHit,
  canFire,
  classifyArmorHitArc,
  computeDirectionalDamage,
  createInitialCameraState,
  createInitialReloadState,
  createInitialTankState,
  createPracticeTargets,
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

  const aim = aimAnglesToWorldPoint(tank, 50, 2, 0);
  assert.ok(Math.abs(aim.yaw - -Math.PI / 2) < 0.01, 'aiming East yields yaw = -PI/2');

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

test('reload cooldown enforces 3-4s delay and tracks progress cleanly', () => {
  const reload = createInitialReloadState(3.5);
  assert.equal(canFire(reload), true);
  assert.equal(triggerReload(reload), true);
  assert.equal(canFire(reload), false);
  assert.equal(triggerReload(reload), false, 'cannot fire while reloading');

  // Step 1.75s -> halfway reloaded
  for (let i = 0; i < 35; i++) {
    stepReload(reload, 0.05);
  }
  const mid = stepReload(reload, 0);
  assert.equal(mid.ready, false);
  assert.ok(Math.abs(mid.progress - 0.5) < 0.03, 'progress is ~0.5 halfway through reload');

  // Finish remaining 1.75s
  let finishedOnce = false;
  for (let i = 0; i < 36; i++) {
    const res = stepReload(reload, 0.05);
    if (res.justFinished) finishedOnce = true;
  }
  assert.equal(finishedOnce, true, 'justFinished fires when reload completes');
  assert.equal(canFire(reload), true);
});

test('fired shell travels with flight time, gravity drop, and impacts terrain or obstacle', () => {
  const pool: ShellState[] = [
    { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, maxAge: 4 },
    { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, maxAge: 4 },
  ];
  const flatGround = () => 0;

  // Fire shell #1 horizontally at y = 2m along -Z
  const spawned = spawnShell(pool, 0, 2, -4.8, 0, 0, -1, BALLISTICS_PARAMS.muzzleSpeed);
  assert.equal(spawned, true);

  const impacts: ShellImpact[] = [];
  // After 0.05s, shell should still be airborne (not instant hitscan!)
  stepShells(pool, [], flatGround, 0.05, impacts);
  assert.equal(pool[0].active, true, 'shell has real flight time and is still airborne');
  assert.ok(pool[0].vy < 0 && pool[0].y < 2, 'gravity pulls shell downward during flight');
  assert.equal(impacts.length, 0);

  // Advance until it hits flat terrain
  let hitTerrain = false;
  for (let i = 0; i < 40; i++) {
    stepShells(pool, [], flatGround, 0.05, impacts);
    if (impacts.some((imp) => imp.hitType === 'terrain')) {
      hitTerrain = true;
      break;
    }
  }
  assert.equal(hitTerrain, true, 'shell drops under gravity and impacts terrain');
  assert.equal(pool[0].active, false, 'shell deactivates on terrain impact');

  // Fire shell #2 into an obstacle collider
  spawnShell(pool, 0, 1.5, -5, 0, 0, -1, 100);
  const obstacle = [{ x: 0, z: -20, radius: 3.0, height: 3.0 }];
  let hitObs = false;
  for (let i = 0; i < 15; i++) {
    stepShells(pool, obstacle, flatGround, 0.05, impacts);
    if (impacts.some((imp) => imp.hitType === 'obstacle')) {
      hitObs = true;
      break;
    }
  }
  assert.equal(hitObs, true, 'shell impacts rock/bunker obstacle and disappears');
});

test('facing-based armor model deals front < side < rear damage across arbitrary yaw', () => {
  const flatGround = () => 0;
  const tank = createInitialTankState(flatGround);
  assert.equal(tank.hp, ARMOR_PARAMS.playerMaxHp);
  assert.equal(tank.maxHp, ARMOR_PARAMS.playerMaxHp);

  // Tank rotated 90 deg left (yaw = +PI/2 faces -X)
  tank.yaw = Math.PI / 2;
  const frontArc = classifyArmorHitArc(tank.yaw, -3, 0);
  const sideArc = classifyArmorHitArc(tank.yaw, 0, 3);
  const rearArc = classifyArmorHitArc(tank.yaw, 3, 0);
  assert.equal(frontArc, 'front');
  assert.equal(sideArc, 'side');
  assert.equal(rearArc, 'rear');

  const frontDmg = computeDirectionalDamage('front');
  const sideDmg = computeDirectionalDamage('side');
  const rearDmg = computeDirectionalDamage('rear');
  assert.ok(frontDmg < sideDmg && sideDmg < rearDmg, 'damage must satisfy front < side < rear');

  // Apply front hit (20) then rear hit (60) -> 20 HP remaining
  const hit1 = applyArmoredHit(tank, tank.x - 2, tank.z);
  assert.equal(hit1.arc, 'front');
  assert.equal(hit1.damage, frontDmg);
  assert.equal(tank.hp, 100 - frontDmg);

  const hit2 = applyArmoredHit(tank, tank.x + 2, tank.z);
  assert.equal(hit2.arc, 'rear');
  assert.equal(hit2.damage, rearDmg);
  assert.equal(tank.hp, Math.max(0, 100 - frontDmg - rearDmg));
});

test('practice target dummies receive directional shell hits and track destruction cleanly', () => {
  const flatGround = () => 0;
  const targets = createPracticeTargets(flatGround);
  assert.equal(targets.length, 2, 'two stationary practice targets are created');

  const alpha = targets[0]; // faces +Z (yaw = PI) toward spawn
  const beta = targets[1]; // angled broadside relative to spawn
  const pool: ShellState[] = [
    { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, maxAge: 4 },
  ];
  const impacts: ShellImpact[] = [];

  // 1. Shoot Target Alpha straight into its front (+Z side)
  spawnShell(pool, alpha.x, alpha.y + 1.2, alpha.z + 12, 0, 0, -1, 90);
  let alphaImpact: ShellImpact | undefined;
  for (let i = 0; i < 15; i++) {
    stepShells(pool, [], flatGround, 0.04, impacts, targets);
    if (impacts.length > 0) {
      alphaImpact = impacts[0];
      break;
    }
  }
  assert.ok(alphaImpact && alphaImpact.hitType === 'target');
  assert.equal(alphaImpact?.hitArc, 'front');
  assert.equal(alphaImpact?.damage, 20);
  assert.equal(alpha.hp, 80);

  // 2. Shoot Target Beta from spawn direction -> strikes side armor (40 dmg)
  const dirBx = beta.x - 0;
  const dirBz = beta.z - 0;
  spawnShell(pool, 0, beta.y + 1.2, 0, dirBx, 0.05, dirBz, 90);
  let betaImpact: ShellImpact | undefined;
  for (let i = 0; i < 20; i++) {
    stepShells(pool, [], flatGround, 0.04, impacts, targets);
    if (impacts.length > 0) {
      betaImpact = impacts[0];
      break;
    }
  }
  assert.ok(betaImpact && betaImpact.hitType === 'target');
  assert.equal(betaImpact?.hitArc, 'side');
  assert.equal(betaImpact?.damage, 40);
  assert.equal(beta.hp, 60);

  // 3. Shoot Target Beta in the rear plate -> 60 dmg destroys it (60 - 60 = 0)
  const fwdBx = -Math.sin(beta.yaw);
  const fwdBz = -Math.cos(beta.yaw);
  spawnShell(
    pool,
    beta.x - fwdBx * 12,
    beta.y + 1.2,
    beta.z - fwdBz * 12,
    fwdBx,
    0,
    fwdBz,
    90,
  );
  let killImpact: ShellImpact | undefined;
  for (let i = 0; i < 15; i++) {
    stepShells(pool, [], flatGround, 0.04, impacts, targets);
    if (impacts.length > 0) {
      killImpact = impacts[0];
      break;
    }
  }
  assert.equal(killImpact?.hitType, 'target');
  assert.equal(killImpact?.hitArc, 'rear');
  assert.equal(killImpact?.damage, 60);
  assert.equal(killImpact?.justDestroyed, true);
  assert.equal(beta.hp, 0);
  assert.equal(beta.destroyed, true);

  // 4. Subsequent hit on wrecked target produces inert obstacle impact with 0 damage
  spawnShell(
    pool,
    beta.x - fwdBx * 12,
    beta.y + 1.2,
    beta.z - fwdBz * 12,
    fwdBx,
    0,
    fwdBz,
    90,
  );
  let wreckImpact: ShellImpact | undefined;
  for (let i = 0; i < 15; i++) {
    stepShells(pool, [], flatGround, 0.04, impacts, targets);
    if (impacts.length > 0) {
      wreckImpact = impacts[0];
      break;
    }
  }
  assert.equal(wreckImpact?.hitType, 'obstacle');
  assert.equal(wreckImpact?.damage, 0);
  assert.equal(beta.hp, 0);
});
