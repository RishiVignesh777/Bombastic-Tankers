import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GAME_SETTINGS,
  SETTINGS_LIMITS,
  SETTINGS_STORAGE_KEY,
  clampMouseSensitivity,
  clampVolume,
  loadGameSettings,
  saveGameSettings,
} from './settings';

test('settings clamping handles out-of-range and non-finite values', () => {
  assert.equal(clampVolume(-0.4), SETTINGS_LIMITS.minVolume);
  assert.equal(clampVolume(1.8), SETTINGS_LIMITS.maxVolume);
  assert.equal(clampVolume(Number.NaN), DEFAULT_GAME_SETTINGS.volume);
  assert.equal(clampVolume(0.45), 0.45);

  assert.equal(clampMouseSensitivity(0.05), SETTINGS_LIMITS.minSensitivity);
  assert.equal(clampMouseSensitivity(9), SETTINGS_LIMITS.maxSensitivity);
  assert.equal(clampMouseSensitivity(Number.POSITIVE_INFINITY), DEFAULT_GAME_SETTINGS.mouseSensitivity);
  assert.equal(clampMouseSensitivity(1.35), 1.35);
});

test('settings persistence round-trips cleanly and falls back on corrupt storage', () => {
  const data = new Map<string, string>();
  const store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
  };

  assert.deepEqual(loadGameSettings(store), DEFAULT_GAME_SETTINGS);

  saveGameSettings({ volume: 0.35, mouseSensitivity: 1.75 }, store);
  assert.deepEqual(loadGameSettings(store), { volume: 0.35, mouseSensitivity: 1.75 });

  data.set(SETTINGS_STORAGE_KEY, '{not-json');
  assert.deepEqual(loadGameSettings(store), DEFAULT_GAME_SETTINGS);

  data.set(SETTINGS_STORAGE_KEY, JSON.stringify({ volume: 4, mouseSensitivity: -1 }));
  assert.deepEqual(loadGameSettings(store), {
    volume: SETTINGS_LIMITS.maxVolume,
    mouseSensitivity: SETTINGS_LIMITS.minSensitivity,
  });
});
