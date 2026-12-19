import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMPAIGN_MISSIONS,
  CAMPAIGN_STORAGE_KEY,
  GRAND_BATTLE_MISSION,
  createInitialCampaignProgress,
  createInitialObjectiveState,
  getMissionById,
  getNextMissionId,
  isMissionUnlocked,
  loadCampaignProgress,
  markMissionCompleted,
  saveCampaignProgress,
  stepMissionObjective,
} from './missions';
import {
  type ShellState,
  createAllyTanks,
  createEnemyTanks,
  createInitialTankState,
  spawnShell,
  stepAllyAI,
  stepShells,
  stepTankPhysics,
} from './physics';
import { setActiveTerrainConfig } from './terrain';

function makeShellPool(size = 6): ShellState[] {
  return Array.from({ length: size }, () => ({
    active: false,
    owner: 'player' as const,
    shooterId: 'player',
    shellKind: 'direct' as const,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    maxAge: 4,
    damage: 30,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    splashRadius: 0,
    splashMaxDamage: 0,
  }));
}

test('campaign defines 4 distinct missions with varied objective types and clear spawns', () => {
  assert.equal(CAMPAIGN_MISSIONS.length, 4);
  const ids = new Set(CAMPAIGN_MISSIONS.map((m) => m.id));
  assert.equal(ids.size, 4);

  const objectiveTypes = new Set(CAMPAIGN_MISSIONS.map((m) => m.objectiveType));
  assert.ok(objectiveTypes.has('destroy_all'));
  assert.ok(objectiveTypes.has('hold_position'));
  assert.ok(objectiveTypes.has('eliminate_hvt'));

  for (const m of CAMPAIGN_MISSIONS) {
    assert.ok(m.name.length > 0 && m.objectiveLine.length > 0);
    assert.ok(m.enemies.length >= 4);
    for (const e of m.enemies) {
      const distFromSpawn = Math.hypot(e.x - m.playerSpawn.x, e.z - m.playerSpawn.z);
      assert.ok(distFromSpawn >= 24, `${m.code} enemy ${e.id} spawns safely away from player`);
    }
    if (m.objectiveType === 'hold_position') {
      assert.ok(m.holdZone && m.holdZone.durationSec >= 20 && m.holdZone.radius >= 10);
    }
    if (m.objectiveType === 'eliminate_hvt') {
      assert.ok(m.hvtEnemyId && m.enemies.some((e) => e.id === m.hvtEnemyId && e.isHvt));
    }
  }
});

test('sequential mission unlock persistence works cleanly and handles corrupt storage', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  let progress = createInitialCampaignProgress();
  assert.equal(isMissionUnlocked(progress, 1), true);
  assert.equal(isMissionUnlocked(progress, 2), false);
  assert.equal(isMissionUnlocked(progress, 3), false);
  assert.equal(isMissionUnlocked(progress, 4), false);

  progress = markMissionCompleted(progress, 1);
  assert.equal(progress.highestUnlocked, 2);
  assert.deepEqual(progress.completedIds, [1]);
  assert.equal(isMissionUnlocked(progress, 2), true);
  assert.equal(isMissionUnlocked(progress, 3), false);

  saveCampaignProgress(progress, mockStorage);
  const reloaded = loadCampaignProgress(mockStorage);
  assert.deepEqual(reloaded, progress);

  // Completing Mission 4 stays capped at 4 and keeps all completed IDs
  let p = markMissionCompleted(reloaded, 2);
  p = markMissionCompleted(p, 3);
  p = markMissionCompleted(p, 4);
  assert.equal(p.highestUnlocked, 4);
  assert.deepEqual(p.completedIds, [1, 2, 3, 4]);
  assert.equal(getNextMissionId(4), null);

  // Corrupt JSON falls back safely to mission 1 unlocked
  store.set(CAMPAIGN_STORAGE_KEY, '{bad json');
  const fallback = loadCampaignProgress(mockStorage);
  assert.deepEqual(fallback, createInitialCampaignProgress());
});

test('destroy_all objective completes only when every hostile is destroyed', () => {
  const mission = getMissionById(1);
  const obj = createInitialObjectiveState(mission);
  const enemies = mission.enemies.map((e) => ({
    id: e.id,
    hp: 100,
    maxHp: 100,
    destroyed: false,
  }));

  enemies[0].destroyed = true;
  enemies[1].destroyed = true;
  stepMissionObjective(obj, mission, { x: 0, z: 0, destroyed: false }, enemies, 0.05);
  assert.equal(obj.completed, false);
  assert.equal(obj.enemiesRemaining, 2);

  enemies[2].destroyed = true;
  enemies[3].destroyed = true;
  stepMissionObjective(obj, mission, { x: 0, z: 0, destroyed: false }, enemies, 0.05);
  assert.equal(obj.completed, true);
  assert.equal(obj.enemiesRemaining, 0);
});

test('hold_position objective ticks only while player is alive inside zone and pauses outside', () => {
  const mission = getMissionById(2);
  const zone = mission.holdZone!;
  const obj = createInitialObjectiveState(mission);
  const enemies = mission.enemies.map((e) => ({
    id: e.id,
    hp: 100,
    maxHp: 100,
    destroyed: false,
  }));

  // Outside zone -> no progress
  stepMissionObjective(
    obj,
    mission,
    { x: zone.x, z: zone.z + zone.radius + 10, destroyed: false },
    enemies,
    0.1,
  );
  assert.equal(obj.playerInZone, false);
  assert.equal(obj.holdElapsedSec, 0);

  // Inside zone -> accumulates
  for (let i = 0; i < 100; i++) {
    stepMissionObjective(obj, mission, { x: zone.x, z: zone.z, destroyed: false }, enemies, 0.1);
  }
  assert.equal(obj.playerInZone, true);
  assert.ok(Math.abs(obj.holdElapsedSec - 10) < 0.05);
  assert.equal(obj.completed, false);

  // Duck outside zone -> progress pauses instead of resetting
  stepMissionObjective(
    obj,
    mission,
    { x: zone.x + zone.radius + 5, z: zone.z, destroyed: false },
    enemies,
    0.1,
  );
  assert.equal(obj.playerInZone, false);
  assert.ok(Math.abs(obj.holdElapsedSec - 10) < 0.05);

  // Destroyed inside zone -> does not tick
  stepMissionObjective(obj, mission, { x: zone.x, z: zone.z, destroyed: true }, enemies, 0.1);
  assert.equal(obj.playerInZone, false);
  assert.ok(Math.abs(obj.holdElapsedSec - 10) < 0.05);

  // Return inside and finish remaining 20s
  for (let i = 0; i < 205; i++) {
    stepMissionObjective(obj, mission, { x: zone.x, z: zone.z, destroyed: false }, enemies, 0.1);
  }
  assert.equal(obj.completed, true);
  assert.equal(obj.holdElapsedSec, zone.durationSec);
});

test('eliminate_hvt objective completes as soon as the HVT is destroyed even with escorts alive', () => {
  const mission = getMissionById(3);
  const obj = createInitialObjectiveState(mission);
  const enemies = mission.enemies.map((e) => ({
    id: e.id,
    hp: e.maxHp ?? 100,
    maxHp: e.maxHp ?? 100,
    destroyed: false,
  }));

  // Destroy all escorts first — mission must stay active while HVT lives
  for (const e of enemies) {
    if (e.id !== mission.hvtEnemyId) e.destroyed = true;
  }
  stepMissionObjective(obj, mission, { x: 0, z: 0, destroyed: false }, enemies, 0.05);
  assert.equal(obj.completed, false);
  assert.equal(obj.hvtDestroyed, false);

  // Now destroy HVT -> mission completes immediately even with live escorts
  const freshEnemies = mission.enemies.map((e) => ({
    id: e.id,
    hp: e.id === mission.hvtEnemyId ? 0 : e.maxHp ?? 100,
    maxHp: e.maxHp ?? 100,
    destroyed: e.id === mission.hvtEnemyId,
  }));
  stepMissionObjective(obj, mission, { x: 0, z: 0, destroyed: false }, freshEnemies, 0.05);
  assert.equal(obj.completed, true);
  assert.equal(obj.hvtDestroyed, true);
  assert.ok(obj.enemiesRemaining > 0);
});

test('Grand Battle expands arena, spreads 12-15 enemies across 3 zones, adds 3 allies, and stays outside campaign unlocks', () => {
  const gb = getMissionById(5);
  assert.equal(gb, GRAND_BATTLE_MISSION);
  assert.equal(gb.isGrandBattle, true);
  assert.ok((gb.playableRadius ?? 0) >= 180, 'playable radius must be significantly expanded');
  assert.ok(gb.enemies.length >= 12 && gb.enemies.length <= 15);
  assert.ok(gb.allies && gb.allies.length === 3);

  const zones = new Set(gb.enemies.map((e) => e.zone));
  assert.deepEqual([...zones].sort(), [1, 2, 3]);

  // Every enemy has tuned range/reload and starts safely outside player sightline swarm
  for (const e of gb.enemies) {
    assert.ok((e.detectionRange ?? 0) > 0 && (e.reloadDuration ?? 0) >= 5.0);
    const dist = Math.hypot(e.x - gb.playerSpawn.x, e.z - gb.playerSpawn.z);
    assert.ok(dist >= 55, `${e.id} must not spawn inside instant swarm range`);
  }

  // Always unlocked and completing it does not mutate sequential campaign progress
  const fresh = createInitialCampaignProgress();
  assert.equal(isMissionUnlocked(fresh, 5), true);
  const after = markMissionCompleted(fresh, 5);
  assert.deepEqual(after, fresh);
});

test('ally AI follows player loosely, engages visible enemies, and shells respect faction immunity', () => {
  const flat = () => 0;
  const player = createInitialTankState(flat, 'medium', { x: 0, z: 40, yaw: 0 });

  const [ally] = createAllyTanks(flat, [
    {
      id: 'ally-1',
      label: 'Sabre-1',
      x: -16,
      z: 68,
      yaw: 0,
      followOffsetX: -16,
      followOffsetZ: 2,
      detectionRange: 60,
      reloadDuration: 4.5,
      initialReload: 0,
    },
  ]);
  const [enemy] = createEnemyTanks(flat, [
    {
      id: 'en-1',
      label: 'Outpost-1',
      unitType: 'tank',
      x: -16,
      z: 12,
      yaw: Math.PI,
      waypoints: [{ x: -16, z: 12 }],
      initialReload: 2,
      detectionRange: 34,
      reloadDuration: 6,
    },
  ]);

  // Ally starts behind player and should move forward loosely while aiming toward enemy
  const startZ = ally.z;
  let fired = false;
  for (let i = 0; i < 60; i++) {
    const res = stepAllyAI(ally, player, [enemy], [], flat, 0.05, () => 0.5, []);
    if (res.shouldFire) fired = true;
  }
  assert.ok(ally.z < startZ - 2, 'ally should advance loosely toward player flank offset');
  assert.equal(fired, true, 'ally should open fire on enemy within detection range');

  // Ally shell ignores player (no friendly fire) and damages enemy
  const pool = makeShellPool(6);
  const spawned = spawnShell(pool, player.x, 1.2, player.z, 0, 0, -1, 80, 'ally', ally.id, 40);
  assert.ok(spawned);
  const impacts = stepShells(pool, [], flat, 0.02, [], [enemy], player, [ally]);
  assert.equal(impacts.length, 0, 'ally shell must not hit the player');
  assert.equal(player.hp, player.maxHp);

  const pool2 = makeShellPool(6);
  spawnShell(pool2, enemy.x, 1.2, enemy.z + 2.5, 0, 0, -1, 80, 'ally', ally.id, 40);
  const enemyImpacts = stepShells(pool2, [], flat, 0.05, [], [enemy], player, [ally]);
  assert.equal(enemyImpacts[0]?.hitType, 'enemy');
  assert.ok(enemy.hp < enemy.maxHp);

  // Enemy shell damages ally
  const allyHpBefore = ally.hp;
  const pool3 = makeShellPool(6);
  spawnShell(pool3, ally.x, 1.2, ally.z - 2.5, 0, 0, 1, 80, 'enemy', enemy.id, 30);
  const allyImpacts = stepShells(pool3, [], flat, 0.05, [], [enemy], player, [ally]);
  assert.equal(allyImpacts[0]?.hitType, 'ally');
  assert.ok(ally.hp < allyHpBefore);
});

test('dynamic terrain config expands playable boundary for Grand Battle', () => {
  const flat = () => 0;
  try {
    setActiveTerrainConfig([], [], 0, 142, 195, 540, 164);
    const tank = createInitialTankState(flat, 'medium', { x: 0, z: 160, yaw: Math.PI });
    for (let i = 0; i < 40; i++) {
      stepTankPhysics(tank, { throttle: 1, steer: 0 }, [], flat, 0.05);
    }
    assert.ok(tank.z > 155 && tank.z < 193, `tank should drive freely beyond campaign 104m radius (got z=${tank.z.toFixed(1)})`);
  } finally {
    setActiveTerrainConfig();
  }
});
