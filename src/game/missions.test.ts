import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMPAIGN_MISSIONS,
  CAMPAIGN_STORAGE_KEY,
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
