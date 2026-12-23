export interface GameSettings {
  volume: number; // 0..1
  mouseSensitivity: number; // 0.25..2.5
}

export const SETTINGS_STORAGE_KEY = 'desert-armor.settings.v1';

export const SETTINGS_LIMITS = {
  minVolume: 0,
  maxVolume: 1,
  minSensitivity: 0.25,
  maxSensitivity: 2.5,
} as const;

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  volume: 1,
  mouseSensitivity: 1,
};

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_GAME_SETTINGS.volume;
  return Math.max(SETTINGS_LIMITS.minVolume, Math.min(SETTINGS_LIMITS.maxVolume, value));
}

export function clampMouseSensitivity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_GAME_SETTINGS.mouseSensitivity;
  return Math.max(
    SETTINGS_LIMITS.minSensitivity,
    Math.min(SETTINGS_LIMITS.maxSensitivity, value),
  );
}

export function loadGameSettings(storage?: Pick<Storage, 'getItem'> | null): GameSettings {
  const store =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!store) return { ...DEFAULT_GAME_SETTINGS };
  try {
    const raw = store.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GAME_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_GAME_SETTINGS };
    }
    return {
      volume:
        typeof parsed.volume === 'number'
          ? clampVolume(parsed.volume)
          : DEFAULT_GAME_SETTINGS.volume,
      mouseSensitivity:
        typeof parsed.mouseSensitivity === 'number'
          ? clampMouseSensitivity(parsed.mouseSensitivity)
          : DEFAULT_GAME_SETTINGS.mouseSensitivity,
    };
  } catch {
    return { ...DEFAULT_GAME_SETTINGS };
  }
}

export function saveGameSettings(
  settings: GameSettings,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const store =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!store) return;
  try {
    const normalized: GameSettings = {
      volume: clampVolume(settings.volume),
      mouseSensitivity: clampMouseSensitivity(settings.mouseSensitivity),
    };
    store.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}
