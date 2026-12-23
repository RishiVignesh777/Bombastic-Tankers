export type ScreenPhase = 'title' | 'briefing' | 'playing' | 'paused' | 'gameover';

export const TRANSITION_TIMING = {
  fadeOutMs: 220,
  fadeInMs: 280,
  veilPeakOpacity: 0.78,
} as const;

/**
 * Returns true for major screen changes between title, mission briefing,
 * gameplay, and results screens that should fade out and fade in smoothly.
 * Pausing/resuming during gameplay remains immediate for responsive control.
 */
export function shouldFadePhaseChange(from: ScreenPhase, to: ScreenPhase): boolean {
  if (from === to) return false;
  if ((from === 'playing' && to === 'paused') || (from === 'paused' && to === 'playing')) {
    return false;
  }
  return true;
}

/**
 * Returns true when transitioning between screens whose 3D camera framing
 * jumps between the orbiting menu camera and active chase/gunner gameplay.
 * Applying a brief translucent veil masks the camera cut during the fade.
 */
export function shouldUseSceneVeil(from: ScreenPhase, to: ScreenPhase): boolean {
  if (from === to) return false;
  const fromMenu = from === 'title' || from === 'briefing';
  const toMenu = to === 'title' || to === 'briefing';
  if (fromMenu && to === 'playing') return true;
  if (from === 'playing' && toMenu) return true;
  if (from === 'gameover' && (toMenu || to === 'playing')) return true;
  if (from === 'paused' && toMenu) return true;
  return false;
}
