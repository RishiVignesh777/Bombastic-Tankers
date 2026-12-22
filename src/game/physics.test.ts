import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRATERS,
  groundHeightAt,
  groundNormalAt,
  craterMaskAt,
} from './terrain';
import {
  MENU_MUSIC_STEP_COUNT,
  computeEngineTargets,
  computeTurretHumTargets,
  getMenuMusicStep,
} from './sound';
import { computeMuzzleFlashEnvelope } from './tankModel';
import {
  TANK_EXPLOSION_COUNTS,
  computeExplosionParticleScale,
  computeTrailEmitDistances,
  computeTrailPuffScale,
} from './effectsPool';
import { computeTreadDustParams } from './dustPool';
import {
  ARMOR_PARAMS,
  ARTILLERY_PARAMS,
  BALLISTICS_PARAMS,
  CAMERA_PARAMS,
  CAMERA_SHAKE_PARAMS,
  COVER_HP_BY_KIND,
  ENEMY_PARAMS,
  HIT_MARKER_PARAMS,
  ObstacleCollider,
  SMOKE_PARAMS,
  ShellImpact,
  ShellState,
  SmokeCloudState,
  TANK_CLASSES,
  TANK_PARAMS,
  aimAnglesToWorldPoint,
  applyArmoredHit,
  canDeploySmoke,
  canFire,
  classifyArmorHitArc,
  computeCameraShakeOffset,
  computeDirectionalDamage,
  computeDirectionalHitMarker,
  computeRadarBlips,
  createEnemyTanks,
  createInitialCameraState,
  createInitialReloadState,
  createInitialSmokeState,
  createInitialTankState,
  damageObstacle,
  deploySmokeScreen,
  getTankClassSpec,
  hasBlastLineOfSight,
  hasLineOfSight,
  isPointInSmoke,
  normalizeAngle,
  segmentIntersectsSmoke,
  solveArtilleryLaunch,
  spawnArtilleryShell,
  spawnShell,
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

function makeShell(overrides: Partial<ShellState> = {}): ShellState {
  return {
    active: false,
    owner: 'player',
    shooterId: 'player',
    shellKind: 'direct',
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    maxAge: 4,
    damage: ARMOR_PARAMS.shellBaseDamage,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    splashRadius: 0,
    splashMaxDamage: 0,
    ...overrides,
  };
}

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
  const pool: ShellState[] = [makeShell(), makeShell()];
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

test('enemy tanks patrol waypoints outside detection range and respect LOS occlusion', () => {
  const flatGround = () => 0;
  const enemies = createEnemyTanks(flatGround);
  assert.ok(enemies.length >= 4 && enemies.length <= 6, 'arena spawns 4-6 AI enemy tanks');
  assert.ok(enemies.every((e) => e.aiMode === 'patrol'));

  // Test LOS occlusion by bunker/wall obstacle and tall ridge
  const clear = hasLineOfSight(0, 0, -25, 0, 0, 0, [], flatGround);
  assert.equal(clear, true);

  const blockedByObstacle = hasLineOfSight(
    0,
    0,
    -25,
    0,
    0,
    0,
    [{ x: 0, z: -12, radius: 4.0, height: 2.8 }],
    flatGround,
  );
  assert.equal(blockedByObstacle, false, 'bunker/wall blocks enemy LOS');

  const ridgeHeight = (x: number, z: number) =>
    Math.abs(z + 12) < 3 && Math.abs(x) < 10 ? 4.2 : 0;
  const blockedByRidge = hasLineOfSight(0, 0, -25, 0, 0, 0, [], ridgeHeight);
  assert.equal(blockedByRidge, false, 'tall terrain ridge blocks enemy LOS');

  // Distant enemy patrols between its waypoints without engaging
  const farPlayer = createInitialTankState(flatGround);
  farPlayer.x = 80;
  farPlayer.z = 80;
  const patrolEnemy = enemies[0];
  const startX = patrolEnemy.x;
  const startZ = patrolEnemy.z;

  for (let i = 0; i < 40; i++) {
    const res = stepEnemyAI(patrolEnemy, farPlayer, [], flatGround, 0.05, () => 0.5);
    assert.equal(res.shouldFire, false);
  }
  assert.equal(patrolEnemy.aiMode, 'patrol');
  assert.ok(
    Math.hypot(patrolEnemy.x - startX, patrolEnemy.z - startZ) > 2.0,
    'patrolling enemy drives along its sector patrol path',
  );
});

test('engaged enemy rotates turret, repositions dynamically, and fires with bounded inaccuracy', () => {
  const flatGround = () => 0;
  const enemies = createEnemyTanks(flatGround);
  const enemy = enemies[0]; // at (-6, -38)
  enemy.reloadRemaining = 0.2;
  const player = createInitialTankState(flatGround); // at (0, 0), within 44m

  const startPos = { x: enemy.x, z: enemy.z };
  let sawTelegraph = false;
  let firedYaw: number | null = null;
  let firedPitch: number | null = null;

  // Deterministic RNG yielding edge of spread (+0.5 * maxSpread)
  const fixedRng = () => 0.75;
  for (let i = 0; i < 60; i++) {
    const res = stepEnemyAI(enemy, player, [], flatGround, 0.05, fixedRng);
    if (res.telegraphStarted) sawTelegraph = true;
    if (res.shouldFire) {
      firedYaw = res.fireYaw;
      firedPitch = res.firePitch;
      break;
    }
  }

  assert.equal(enemy.aiMode, 'engage', 'enemy switches to engage within detectionRange + clear LOS');
  assert.equal(sawTelegraph, true, 'enemy telegraphs before firing');
  assert.ok(firedYaw !== null && firedPitch !== null, 'enemy fires when reload + telegraph complete');
  assert.ok(
    Math.hypot(enemy.x - startPos.x, enemy.z - startPos.z) > 1.5,
    'engaged enemy repositions instead of standing stationary',
  );

  // Check turret aimed toward player & spread is bounded within ENEMY_PARAMS
  const exactAim = aimAnglesToWorldPoint(enemy, player.x, player.y + 1.4, player.z);
  const yawDiff = Math.abs(normalizeAngle(firedYaw! - exactAim.yaw));
  assert.ok(
    yawDiff <= ENEMY_PARAMS.maxYawSpread + 0.25,
    'fired yaw tracks player with bounded random spread',
  );
  assert.ok(enemy.reloadRemaining > 3.5, 'enemy starts reload cooldown after firing');
});

test('player and enemy shells both apply facing-based front/side/rear armor damage', () => {
  const flatGround = () => 0;
  const enemies = createEnemyTanks(flatGround);
  const target = enemies[0]; // at (-6, -38), yaw = PI (faces +Z)
  const player = createInitialTankState(flatGround); // at (0, 0), yaw = 0 (faces -Z)

  const pool: ShellState[] = [makeShell(), makeShell()];
  const impacts: ShellImpact[] = [];

  // 1. Player shoots enemy in the front (+Z side) -> 20 dmg
  spawnShell(pool, target.x, target.y + 1.2, target.z + 12, 0, 0, -1, 90, 'player', 'player');
  let enemyHit: ShellImpact | undefined;
  for (let i = 0; i < 15; i++) {
    stepShells(pool, [], flatGround, 0.04, impacts, enemies, player);
    if (impacts.length > 0) {
      enemyHit = impacts[0];
      break;
    }
  }
  assert.equal(enemyHit?.hitType, 'enemy');
  assert.equal(enemyHit?.hitArc, 'front');
  assert.equal(enemyHit?.damage, 20);
  assert.equal(target.hp, 80);

  // 2. Player shoots enemy in the rear (-Z side) -> 60 dmg (leaves 20 HP), then side (40 dmg) destroys it
  spawnShell(pool, target.x, target.y + 1.2, target.z - 12, 0, 0, 1, 90, 'player', 'player');
  for (let i = 0; i < 15; i++) {
    stepShells(pool, [], flatGround, 0.04, impacts, enemies, player);
    if (impacts.length > 0) break;
  }
  assert.equal(target.hp, 20);

  spawnShell(pool, target.x + 12, target.y + 1.2, target.z, -1, 0, 0, 90, 'player', 'player');
  let destroyHit: ShellImpact | undefined;
  for (let i = 0; i < 15; i++) {
    stepShells(pool, [], flatGround, 0.04, impacts, enemies, player);
    if (impacts.length > 0) {
      destroyHit = impacts[0];
      break;
    }
  }
  assert.equal(destroyHit?.hitType, 'enemy');
  assert.equal(destroyHit?.hitArc, 'side');
  assert.equal(destroyHit?.damage, 40);
  assert.equal(destroyHit?.justDestroyed, true);
  assert.equal(target.destroyed, true);

  // 3. Enemy shell hits player front (20 dmg), side (40 dmg), and rear (60 dmg -> destroys player)
  spawnShell(pool, player.x, player.y + 1.2, player.z - 12, 0, 0, 1, 90, 'enemy', 'enemy-2');
  let pFront: ShellImpact | undefined;
  for (let i = 0; i < 15; i++) {
    stepShells(pool, [], flatGround, 0.04, impacts, enemies, player);
    if (impacts.length > 0) {
      pFront = impacts[0];
      break;
    }
  }
  assert.equal(pFront?.hitType, 'player');
  assert.equal(pFront?.hitArc, 'front');
  assert.equal(pFront?.damage, 20);
  assert.equal(player.hp, 80);

  spawnShell(pool, player.x + 12, player.y + 1.2, player.z, -1, 0, 0, 90, 'enemy', 'enemy-2');
  let pSide: ShellImpact | undefined;
  for (let i = 0; i < 15; i++) {
    stepShells(pool, [], flatGround, 0.04, impacts, enemies, player);
    if (impacts.length > 0) {
      pSide = impacts[0];
      break;
    }
  }
  assert.equal(pSide?.hitType, 'player');
  assert.equal(pSide?.hitArc, 'side');
  assert.equal(pSide?.damage, 40);
  assert.equal(player.hp, 40);

  spawnShell(pool, player.x, player.y + 1.2, player.z + 12, 0, 0, -1, 90, 'enemy', 'enemy-2');
  let pRear: ShellImpact | undefined;
  for (let i = 0; i < 15; i++) {
    stepShells(pool, [], flatGround, 0.04, impacts, enemies, player);
    if (impacts.length > 0) {
      pRear = impacts[0];
      break;
    }
  }
  assert.equal(pRear?.hitType, 'player');
  assert.equal(pRear?.hitArc, 'rear');
  assert.equal(pRear?.damage, 60);
  assert.equal(pRear?.justDestroyed, true);
  assert.equal(player.hp, 0);
  assert.equal(player.destroyed, true);
});

test('computeRadarBlips projects relative enemy positions and clamps distant targets to rim', () => {
  const flatGround = () => 0;
  const enemies = createEnemyTanks(flatGround);
  enemies[0].x = 0;
  enemies[0].z = -37.5; // Straight north (-Z), half of 75m range -> (0, -0.5)
  enemies[1].x = 75;
  enemies[1].z = 0; // Straight east (+X), at edge of 75m range -> (+1, 0)
  enemies[2].x = 0;
  enemies[2].z = 120; // Far south (+Z), beyond 75m -> clamped to (0, +1)

  const blipsFacingNorth = computeRadarBlips(0, 0, 0, enemies, 75);
  assert.ok(Math.abs(blipsFacingNorth[0].nx) < 1e-4);
  assert.ok(Math.abs(blipsFacingNorth[0].ny - -0.5) < 1e-4);
  assert.equal(blipsFacingNorth[0].clamped, false);

  assert.ok(Math.abs(blipsFacingNorth[1].nx - 1.0) < 1e-4);
  assert.ok(Math.abs(blipsFacingNorth[1].ny) < 1e-4);

  assert.equal(blipsFacingNorth[2].clamped, true);
  assert.ok(Math.abs(blipsFacingNorth[2].nx) < 1e-4);
  assert.ok(Math.abs(blipsFacingNorth[2].ny - 1.0) < 1e-4);

  // Rotate reference heading East (yaw = -PI/2): enemy[1] (at +X) is now straight ahead (ny = -1, nx = 0)
  const blipsFacingEast = computeRadarBlips(0, 0, -Math.PI / 2, enemies, 75);
  assert.ok(Math.abs(blipsFacingEast[1].nx) < 1e-4);
  assert.ok(Math.abs(blipsFacingEast[1].ny - -1.0) < 1e-4);
  // enemy[0] (at -Z) is now to our left (nx = -0.5, ny = 0)
  assert.ok(Math.abs(blipsFacingEast[0].nx - -0.5) < 1e-4);
  assert.ok(Math.abs(blipsFacingEast[0].ny) < 1e-4);
});

test('Light and Heavy tank classes scale speed, armor, reload, and shell damage while Medium stays baseline', () => {
  const flatGround = () => 0;
  const light = createInitialTankState(flatGround, 'light');
  const medium = createInitialTankState(flatGround, 'medium');
  const heavy = createInitialTankState(flatGround, 'heavy');

  assert.equal(medium.maxHp, ARMOR_PARAMS.playerMaxHp);
  assert.equal(medium.shellDamage, ARMOR_PARAMS.shellBaseDamage);
  assert.equal(TANK_CLASSES.medium.maxForwardSpeed, TANK_PARAMS.maxForwardSpeed);
  assert.equal(TANK_CLASSES.medium.reloadDuration, BALLISTICS_PARAMS.reloadDuration);

  assert.ok(light.maxHp < medium.maxHp && medium.maxHp < heavy.maxHp, 'armor scales light < medium < heavy');
  assert.ok(
    TANK_CLASSES.light.reloadDuration < TANK_CLASSES.medium.reloadDuration &&
      TANK_CLASSES.medium.reloadDuration < TANK_CLASSES.heavy.reloadDuration,
    'reload scales light < medium < heavy',
  );
  assert.ok(
    light.shellDamage <= medium.shellDamage && medium.shellDamage < heavy.shellDamage,
    'heavy tank deals more damage per shot',
  );

  // Compare driving top speed after sustained throttle
  const lightSpec = getTankClassSpec('light');
  const heavySpec = getTankClassSpec('heavy');
  for (let i = 0; i < 60; i++) {
    stepTankPhysics(light, { throttle: 1, steer: 0 }, [], flatGround, 0.05, lightSpec.maxForwardSpeed, lightSpec);
    stepTankPhysics(heavy, { throttle: 1, steer: 0 }, [], flatGround, 0.05, heavySpec.maxForwardSpeed, heavySpec);
  }
  assert.ok(light.forwardSpeed > heavy.forwardSpeed + 7, 'light tank drives significantly faster than heavy tank');

  // Heavy shell deals 60 * 1.5 = 90 on rear arc vs Medium 60
  const enemies = createEnemyTanks(flatGround);
  const target = enemies[0]; // faces +Z
  const pool: ShellState[] = [makeShell()];
  const impacts: ShellImpact[] = [];
  spawnShell(pool, target.x, target.y + 1.2, target.z - 12, 0, 0, 1, 90, 'player', 'player', heavy.shellDamage);
  for (let i = 0; i < 15; i++) {
    stepShells(pool, [], flatGround, 0.04, impacts, enemies, heavy);
    if (impacts.length > 0) break;
  }
  assert.equal(impacts[0]?.damage, 90, 'heavy tank shell applies scaled rear armor damage');
});

test('artillery unit stays anchored, fires high-arc indirect shells over cover, and applies cover-aware splash', () => {
  const flatGround = () => 0;
  const enemies = createEnemyTanks(flatGround);
  const arty = enemies.find((e) => e.unitType === 'artillery');
  assert.ok(arty, 'arena includes an artillery unit');

  const player = createInitialTankState(flatGround, 'medium');
  player.x = 0;
  player.z = 0;

  // Put a solid tall bunker directly between artillery and player — artillery must still engage & fire indirectly!
  const bunkerWall = [{ x: -12, z: -37, radius: 5.5, height: 4.5 }];
  const startX = arty!.x;
  const startZ = arty!.z;
  arty!.reloadRemaining = 0.25;

  let firedResult: ReturnType<typeof stepEnemyAI> | null = null;
  for (let i = 0; i < 90; i++) {
    const res = stepEnemyAI(arty!, player, bunkerWall, flatGround, 0.05, () => 0.5);
    if (res.shouldFire) {
      firedResult = res;
      break;
    }
  }

  assert.equal(arty!.aiMode, 'engage', 'artillery detects player from long range even behind cover');
  assert.ok(Math.hypot(arty!.x - startX, arty!.z - startZ) < 2.5, 'artillery stays mostly stationary');
  assert.ok(arty!.barrelPitch > 0.55, 'artillery elevates howitzer steeply skyward');
  assert.ok(firedResult && firedResult.fireKind === 'artillery', 'artillery fires indirect barrage shell');

  // Verify solved trajectory arcs high over a tall wall and lands on target
  const launch = solveArtilleryLaunch(arty!.x, arty!.y + 2.2, arty!.z, 0, 0, 0);
  assert.ok(launch.vy > 22 && launch.pitch > 0.65, 'indirect shell has steep upward launch angle');

  const pool: ShellState[] = [makeShell(), makeShell()];
  const impacts: ShellImpact[] = [];
  spawnArtilleryShell(pool, arty!.x, arty!.y + 2.4, arty!.z, 3.4, 0, 0, arty!.id);

  let maxHeight = 0;
  let sawGroundImpact = false;
  let sawSplashOnExposedPlayer = false;
  for (let i = 0; i < 120; i++) {
    if (pool[0].active) maxHeight = Math.max(maxHeight, pool[0].y);
    stepShells(pool, bunkerWall, flatGround, 0.05, impacts, enemies, player);
    if (impacts.some((imp) => imp.hitType === 'terrain')) sawGroundImpact = true;
    if (impacts.some((imp) => imp.hitType === 'player' && imp.isSplash)) sawSplashOnExposedPlayer = true;
    if (sawGroundImpact) break;
  }
  assert.ok(maxHeight > 18, 'artillery shell arcs high overhead');
  assert.equal(sawGroundImpact, true);
  assert.equal(sawSplashOnExposedPlayer, true, 'exposed player near impact takes blast splash damage');

  // Now verify bunker obstacle shields player from splash when placed between blast and player
  const shieldedPlayer = createInitialTankState(flatGround, 'medium');
  shieldedPlayer.x = 0;
  shieldedPlayer.z = 0;
  const coverObstacles = [{ x: 0, z: -2.0, radius: 1.6, height: 3.0 }];
  spawnArtilleryShell(pool, 0, 12, -3.5, 0, 0, -3.5, arty!.id);
  let shieldedHit = false;
  for (let i = 0; i < 50; i++) {
    stepShells(pool, coverObstacles, flatGround, 0.05, impacts, enemies, shieldedPlayer);
    if (impacts.some((imp) => imp.hitType === 'player')) shieldedHit = true;
  }
  assert.equal(shieldedHit, false, 'bunker/wall cover shields player from nearby artillery splash');
  assert.equal(shieldedPlayer.hp, shieldedPlayer.maxHp);
});

test('tactical smoke screen enforces duration & cooldown, blocks LOS, breaks enemy tank lock, and disrupts artillery spotting', () => {
  const flatGround = () => 0;
  const smoke = createInitialSmokeState();
  const cloud: SmokeCloudState = {
    active: false,
    x: 0,
    y: 0,
    z: 0,
    radius: SMOKE_PARAMS.radius,
    age: 0,
    duration: SMOKE_PARAMS.duration,
  };

  assert.equal(canDeploySmoke(smoke), true);
  assert.equal(deploySmokeScreen(smoke, cloud, 0, 0, 0), true);
  assert.equal(canDeploySmoke(smoke), false, 'smoke cannot be re-deployed during cooldown');
  assert.equal(deploySmokeScreen(smoke, cloud, 10, 0, 10), false);
  assert.equal(cloud.active, true);
  assert.equal(isPointInSmoke(0, 0, [cloud]), true);
  assert.equal(isPointInSmoke(SMOKE_PARAMS.radius + 2, 0, [cloud]), false);

  // Smoke cloud blocks direct LOS across or inside it
  assert.equal(hasLineOfSight(0, 0, -25, 0, 0, 25, [], flatGround, [cloud]), false);
  assert.equal(segmentIntersectsSmoke(0, 0, -25, 0, [cloud]), true);

  // Step halfway through active duration -> cloud still active & on cooldown
  for (let i = 0; i < 80; i++) {
    stepSmokeScreen(smoke, cloud, 0.05);
  }
  assert.equal(cloud.active, true);
  assert.equal(canDeploySmoke(smoke), false);

  // Step past 8.0s duration -> cloud dissipates and LOS clears, still on cooldown
  for (let i = 0; i < 85; i++) {
    stepSmokeScreen(smoke, cloud, 0.05);
  }
  assert.equal(cloud.active, false);
  assert.equal(canDeploySmoke(smoke), false);
  assert.equal(hasLineOfSight(0, 0, -25, 0, 0, 25, [], flatGround, [cloud]), true);

  // Step remaining cooldown -> ready again
  for (let i = 0; i < 130; i++) {
    stepSmokeScreen(smoke, cloud, 0.05);
  }
  assert.equal(canDeploySmoke(smoke), true);

  // Re-deploy smoke on player and verify engaged tank & artillery break telegraph/engagement
  deploySmokeScreen(smoke, cloud, 0, 0, 0);
  const player = createInitialTankState(flatGround, 'medium');
  const enemies = createEnemyTanks(flatGround);
  const vanguard = enemies[0]; // direct tank within range
  const arty = enemies.find((e) => e.unitType === 'artillery')!;

  vanguard.aiMode = 'engage';
  vanguard.losMemoryTimer = ENEMY_PARAMS.losMemoryDuration;
  vanguard.telegraphTimer = 0.25;
  vanguard.reloadRemaining = 0;

  arty.aiMode = 'engage';
  arty.losMemoryTimer = ENEMY_PARAMS.losMemoryDuration;
  arty.telegraphTimer = 0.4;
  arty.reloadRemaining = 0;

  // Smoke immediately clears telegraphs and accelerates disengagement (~1.3s at 3.5x decay vs 4.5s)
  for (let i = 0; i < 30; i++) {
    const tRes = stepEnemyAI(vanguard, player, [], flatGround, 0.05, () => 0.5, [cloud]);
    const aRes = stepEnemyAI(arty, player, [], flatGround, 0.05, () => 0.5, [cloud]);
    assert.equal(tRes.shouldFire, false, 'tank concealed by smoke must not complete shot');
    assert.equal(aRes.shouldFire, false, 'artillery must not complete barrage while player is in smoke');
  }
  assert.equal(vanguard.aiMode, 'patrol', 'tank reverts to patrol quickly when sightline is smoked');
  assert.equal(arty.aiMode, 'patrol', 'artillery loses spotter lock when player hides in smoke');
});

test('destructible cover chips down under shells, shares HP across wall segments, collapses to expose targets, and leaves terrain indestructible', () => {
  const flatGround = () => 0;
  const wallMax = COVER_HP_BY_KIND.wall;
  const obstacles: ObstacleCollider[] = [
    { x: -2.2, z: -12, radius: 2.3, height: 2.35, id: 'wall-0', kind: 'wall', hp: wallMax, maxHp: wallMax, destroyed: false },
    { x: 2.2, z: -12, radius: 2.3, height: 2.35, id: 'wall-0', kind: 'wall', hp: wallMax, maxHp: wallMax, destroyed: false },
    { x: 0, z: -30, radius: 2.4, height: 2.4, id: 'rock-0', kind: 'rock', hp: COVER_HP_BY_KIND.rock, maxHp: COVER_HP_BY_KIND.rock, destroyed: false },
  ];

  // Intact wall blocks LOS, blast LOS, and tank movement
  assert.equal(hasLineOfSight(-2.2, 0, 0, -2.2, 0, -24, obstacles, flatGround), false);
  assert.equal(hasBlastLineOfSight(-2.2, 0, 0, -2.2, 0, -24, obstacles, flatGround), false);

  const player = createInitialTankState(flatGround, 'medium', { x: -2.2, z: -8, yaw: 0 });
  for (let i = 0; i < 20; i++) {
    stepTankPhysics(player, { throttle: 1, steer: 0 }, obstacles, flatGround, 0.05);
  }
  assert.ok(player.z > -9.2, `intact wall must block tank driving through (z=${player.z.toFixed(2)})`);

  // Chip left half of wall via shell, then right half -> shared HP pool updates both siblings
  const pool: ShellState[] = Array.from({ length: 4 }, () => ({
    active: false,
    owner: 'player' as const,
    shooterId: 'player',
    shellKind: 'direct' as const,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    age: 0, maxAge: 4, damage: 40,
    targetX: 0, targetY: 0, targetZ: 0, splashRadius: 0, splashMaxDamage: 0,
  }));
  const impacts: ShellImpact[] = [];

  // Shot 1: player shell hits left wall half (120 -> 80)
  spawnShell(pool, -2.2, 1.2, -9, 0, 0, -1, 80, 'player', 'player', 40);
  stepShells(pool, obstacles, flatGround, 0.05, impacts);
  assert.equal(impacts[0]?.hitType, 'obstacle');
  assert.equal(impacts[0]?.coverId, 'wall-0');
  assert.equal(impacts[0]?.coverHp, 80);
  assert.equal(impacts[0]?.coverDestroyed, false);
  assert.equal(obstacles[1].hp, 80, 'sibling wall collider shares unified HP');

  // Shot 2: enemy shell hits right wall half (80 -> 40)
  spawnShell(pool, 2.2, 1.2, -15, 0, 0, 1, 80, 'enemy', 'en-1', 40);
  stepShells(pool, obstacles, flatGround, 0.05, impacts);
  assert.equal(impacts[0]?.coverHp, 40);
  assert.equal(obstacles[0].hp, 40);

  // Shot 3: finishing shot destroys entire wall
  spawnShell(pool, -2.2, 1.2, -9, 0, 0, -1, 80, 'player', 'player', 40);
  stepShells(pool, obstacles, flatGround, 0.05, impacts);
  assert.equal(impacts[0]?.coverDestroyed, true);
  assert.equal(obstacles[0].destroyed, true);
  assert.equal(obstacles[1].destroyed, true);

  // Destroyed wall no longer blocks LOS, blast splash, shells, or tank movement
  assert.equal(hasLineOfSight(-2.2, 0, 0, -2.2, 0, -24, obstacles, flatGround), true);
  assert.equal(hasBlastLineOfSight(-2.2, 0, 0, -2.2, 0, -24, obstacles, flatGround), true);

  for (let i = 0; i < 40; i++) {
    stepTankPhysics(player, { throttle: 1, steer: 0 }, obstacles, flatGround, 0.05);
  }
  assert.ok(player.z < -12, `tank should drive right through collapsed wall (z=${player.z.toFixed(2)})`);

  // Ground / terrain stays indestructible
  spawnShell(pool, 20, 1.2, 20, 0, -0.5, -1, 60, 'player', 'player', 40);
  for (let i = 0; i < 20; i++) {
    stepShells(pool, obstacles, flatGround, 0.05, impacts);
    if (impacts.length > 0) break;
  }
  assert.equal(impacts[0]?.hitType, 'terrain');
  assert.equal(impacts[0]?.coverId, undefined);
  assert.equal(impacts[0]?.coverDestroyed, undefined);

  // Artillery ground splash chips nearby boulder cover
  const rockHpBefore = obstacles[2].hp!;
  spawnArtilleryShell(pool, 0, 15, -26, 0, 0, -26, 'arty-1');
  let rockSplashHit = false;
  for (let i = 0; i < 60; i++) {
    stepShells(pool, obstacles, flatGround, 0.05, impacts);
    if (impacts.some((imp) => imp.coverId === 'rock-0' && imp.isSplash)) {
      rockSplashHit = true;
      break;
    }
  }
  assert.equal(rockSplashHit, true, 'artillery splash should chip nearby cover');
  assert.ok(obstacles[2].hp! < rockHpBefore);

  // Direct damageObstacle on already-destroyed or indestructible obstacle returns damaged:false
  assert.equal(damageObstacle(obstacles, 0, 40).damaged, false);
  const indestructible: ObstacleCollider[] = [{ x: 0, z: 0, radius: 2 }];
  assert.equal(damageObstacle(indestructible, 0, 40).damaged, false);
});

test('computeEngineTargets scales pitch, harmonic, filter cutoff, and volume smoothly with throttle load', () => {
  const idle = computeEngineTargets(0, false);
  const half = computeEngineTargets(0.5, false);
  const full = computeEngineTargets(1, false);
  const rev = computeEngineTargets(1, true);

  assert.ok(idle.frequencyHz < half.frequencyHz && half.frequencyHz < full.frequencyHz);
  assert.ok(idle.harmonicHz < half.harmonicHz && half.harmonicHz < full.harmonicHz);
  assert.ok(idle.filterHz < half.filterHz && half.filterHz < full.filterHz);
  assert.ok(idle.gain < half.gain && half.gain < full.gain);
  assert.ok(rev.frequencyHz < full.frequencyHz && rev.gain === full.gain);
  assert.deepEqual(computeEngineTargets(-2, false), idle);
  assert.deepEqual(computeEngineTargets(3, false), full);
});

test('computeTurretHumTargets stays silent when stationary and scales hum with rotation speed', () => {
  const still = computeTurretHumTargets(0);
  const micro = computeTurretHumTargets(0.02);
  const slow = computeTurretHumTargets(0.35);
  const fast = computeTurretHumTargets(1.6);

  assert.equal(still.rotating, false);
  assert.equal(still.gain, 0);
  assert.equal(micro.rotating, false);
  assert.equal(micro.gain, 0);
  assert.equal(slow.rotating, true);
  assert.equal(fast.rotating, true);
  assert.ok(slow.frequencyHz < fast.frequencyHz);
  assert.ok(slow.gain < fast.gain);
});

test('getMenuMusicStep loops cleanly over 16 beats with valid frequencies and melodic motif', () => {
  const first = getMenuMusicStep(0);
  const wrapped = getMenuMusicStep(MENU_MUSIC_STEP_COUNT);
  assert.deepEqual(wrapped, first);
  assert.ok(first.bassHz > 40 && first.bassHz < 120);
  assert.ok(first.padHz[0] > 100 && first.padHz[1] > first.padHz[0]);
  assert.ok(first.motifHz !== null && first.motifHz > 200);
});

test('computeMuzzleFlashEnvelope hides below threshold and scales core/outer layers monotonically', () => {
  const off = computeMuzzleFlashEnvelope(0);
  const tiny = computeMuzzleFlashEnvelope(0.015);
  const mid = computeMuzzleFlashEnvelope(0.5);
  const peak = computeMuzzleFlashEnvelope(1);
  const over = computeMuzzleFlashEnvelope(1.8);

  assert.equal(off.visible, false);
  assert.equal(tiny.visible, false);
  assert.equal(mid.visible, true);
  assert.equal(peak.visible, true);
  assert.ok(mid.coreOpacity > mid.outerOpacity);
  assert.ok(mid.forwardScale < peak.forwardScale);
  assert.ok(mid.sideScale < peak.sideScale);
  assert.ok(mid.discScale < peak.discScale);
  assert.deepEqual(over, peak);
});

test('shell trail helpers space puffs evenly across variable segments and taper scale cleanly to zero', () => {
  const first = computeTrailEmitDistances(0, 5.1, 1.65);
  assert.equal(first.distances.length, 3);
  assert.ok(Math.abs(first.distances[0] - 1.65) < 1e-6);
  assert.ok(Math.abs(first.distances[1] - 3.3) < 1e-6);
  assert.ok(Math.abs(first.distances[2] - 4.95) < 1e-6);
  assert.ok(Math.abs(first.nextAccum - 0.15) < 1e-6);

  const next = computeTrailEmitDistances(first.nextAccum, 1.55, 1.65);
  assert.equal(next.distances.length, 1);
  assert.ok(Math.abs(next.distances[0] - 1.5) < 1e-6);

  const startScale = computeTrailPuffScale(0.7, 0);
  const midScale = computeTrailPuffScale(0.7, 0.35);
  const endScale = computeTrailPuffScale(0.7, 1);
  assert.ok(startScale > 0);
  assert.ok(midScale > startScale);
  assert.equal(endScale, 0);
});

test('tank explosion burst defines core/fire/smoke layers and expands cleanly before fading out', () => {
  assert.ok(TANK_EXPLOSION_COUNTS.core > 0);
  assert.ok(TANK_EXPLOSION_COUNTS.fire >= 16);
  assert.ok(TANK_EXPLOSION_COUNTS.smoke >= 12);

  const fireStart = computeExplosionParticleScale(1.0, 0, false);
  const firePeak = computeExplosionParticleScale(1.0, 0.35, false);
  const fireEnd = computeExplosionParticleScale(1.0, 1, false);
  assert.ok(firePeak > fireStart);
  assert.equal(fireEnd, 0);

  const smokeStart = computeExplosionParticleScale(1.2, 0, true);
  const smokeMid = computeExplosionParticleScale(1.2, 0.45, true);
  const smokeEnd = computeExplosionParticleScale(1.2, 1, true);
  assert.ok(smokeMid > smokeStart);
  assert.equal(smokeEnd, 0);
});

test('computeTreadDustParams stays inactive at rest and scales emission and size with speed', () => {
  const idle = computeTreadDustParams(0, 0, 18);
  const creep = computeTreadDustParams(0.4, 0, 18);
  const slow = computeTreadDustParams(4, 0, 18);
  const fast = computeTreadDustParams(18, 0, 18);
  const reverse = computeTreadDustParams(-12, 0, 18);

  assert.equal(idle.active, false);
  assert.equal(creep.active, false);
  assert.equal(slow.active, true);
  assert.equal(fast.active, true);
  assert.equal(reverse.active, true);
  assert.ok(slow.emitRatePerSec < reverse.emitRatePerSec);
  assert.ok(reverse.emitRatePerSec < fast.emitRatePerSec);
  assert.ok(slow.baseScale < fast.baseScale);
  assert.ok(slow.liftSpeed < fast.liftSpeed);
  assert.ok(slow.backSpeed < fast.backSpeed);
  assert.ok(slow.lifeSec < fast.lifeSec);
});

test('computeCameraShakeOffset stays zero at rest and remains subtle and tighter in gunner sight', () => {
  const rest = computeCameraShakeOffset(0, 1.5, 'chase');
  assert.equal(rest.magnitude, 0);
  assert.equal(rest.right, 0);
  assert.equal(rest.up, 0);

  const fireChase = computeCameraShakeOffset(CAMERA_SHAKE_PARAMS.fireTrauma, 1.2, 'chase');
  const hitChase = computeCameraShakeOffset(CAMERA_SHAKE_PARAMS.hitFrontSideTrauma, 1.2, 'chase');
  const fireGunner = computeCameraShakeOffset(CAMERA_SHAKE_PARAMS.fireTrauma, 1.2, 'gunner');

  assert.ok(fireChase.magnitude > 0.08 && fireChase.magnitude < 0.2);
  assert.ok(hitChase.magnitude > fireChase.magnitude && hitChase.magnitude < 0.28);
  assert.ok(fireGunner.magnitude > 0 && fireGunner.magnitude < 0.05);
  assert.ok(fireGunner.magnitude < fireChase.magnitude);
  assert.ok(fireGunner.lookScale < fireChase.lookScale);
});

test('computeDirectionalHitMarker maps relative enemy bearing accurately and fades cleanly', () => {
  const rest = computeDirectionalHitMarker(0, 0, 0, -1, 0, -30, 0);
  assert.equal(rest.active, false);
  assert.equal(rest.opacity, 0);

  const ahead = computeDirectionalHitMarker(0, 0, 0, -1, 0, -30, HIT_MARKER_PARAMS.durationSec);
  const right = computeDirectionalHitMarker(0, 0, 0, -1, 30, 0, HIT_MARKER_PARAMS.durationSec);
  const left = computeDirectionalHitMarker(0, 0, 0, -1, -30, 0, HIT_MARKER_PARAMS.durationSec);
  const behind = computeDirectionalHitMarker(0, 0, 0, -1, 0, 30, HIT_MARKER_PARAMS.durationSec);
  const rotatedRight = computeDirectionalHitMarker(0, 0, 1, 0, 0, 30, HIT_MARKER_PARAMS.durationSec);
  const midFade = computeDirectionalHitMarker(0, 0, 0, -1, 0, -30, HIT_MARKER_PARAMS.durationSec * 0.5);

  assert.equal(ahead.active, true);
  assert.ok(Math.abs(ahead.angleDeg) < 0.01);
  assert.ok(Math.abs(right.angleDeg - 90) < 0.01);
  assert.ok(Math.abs(left.angleDeg + 90) < 0.01);
  assert.ok(Math.abs(Math.abs(behind.angleDeg) - 180) < 0.01);
  assert.ok(Math.abs(rotatedRight.angleDeg - 90) < 0.01);
  assert.ok(ahead.opacity === 1 && midFade.opacity > 0 && midFade.opacity < 0.6);
});

test('stepShells records sourceOwner on enemy hits to distinguish player from ally shots', () => {
  const flat = () => 0;
  const enemy = createEnemyTanks(flat)[0];
  enemy.x = 0;
  enemy.y = 0;
  enemy.z = -18;
  enemy.yaw = 0;
  enemy.hp = 100;
  enemy.maxHp = 100;
  enemy.destroyed = false;

  const shells: ShellState[] = [makeShell(), makeShell()];
  assert.equal(spawnShell(shells, 0, 1.4, -4, 0, 0, -1, 100, 'player', 'player', 20), true);
  const playerImpacts: ShellImpact[] = [];
  for (let i = 0; i < 12 && playerImpacts.length === 0; i++) {
    stepShells(shells, [], flat, 0.03, playerImpacts, [enemy]);
  }
  assert.equal(playerImpacts[0]?.hitType, 'enemy');
  assert.equal(playerImpacts[0]?.sourceOwner, 'player');

  shells[0].active = false;
  assert.equal(spawnShell(shells, 0, 1.4, -4, 0, 0, -1, 100, 'ally', 'ally-1', 20), true);
  const allyImpacts: ShellImpact[] = [];
  for (let i = 0; i < 12 && allyImpacts.length === 0; i++) {
    stepShells(shells, [], flat, 0.03, allyImpacts, [enemy]);
  }
  assert.equal(allyImpacts[0]?.hitType, 'enemy');
  assert.equal(allyImpacts[0]?.sourceOwner, 'ally');
});





