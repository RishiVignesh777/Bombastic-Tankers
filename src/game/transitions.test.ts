import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRANSITION_TIMING,
  shouldFadePhaseChange,
  shouldUseSceneVeil,
} from './transitions';

test('shouldFadePhaseChange fades major screen transitions while keeping pause crisp', () => {
  assert.equal(shouldFadePhaseChange('title', 'title'), false);
  assert.equal(shouldFadePhaseChange('playing', 'paused'), false);
  assert.equal(shouldFadePhaseChange('paused', 'playing'), false);

  assert.equal(shouldFadePhaseChange('title', 'briefing'), true);
  assert.equal(shouldFadePhaseChange('briefing', 'title'), true);
  assert.equal(shouldFadePhaseChange('title', 'playing'), true);
  assert.equal(shouldFadePhaseChange('briefing', 'playing'), true);
  assert.equal(shouldFadePhaseChange('playing', 'gameover'), true);
  assert.equal(shouldFadePhaseChange('gameover', 'briefing'), true);
  assert.equal(shouldFadePhaseChange('gameover', 'playing'), true);
  assert.equal(shouldFadePhaseChange('gameover', 'title'), true);
  assert.ok(TRANSITION_TIMING.fadeOutMs > 0 && TRANSITION_TIMING.fadeInMs > 0);
});

test('shouldUseSceneVeil masks camera jumps without darkening same-camera dissolves', () => {
  assert.equal(shouldUseSceneVeil('title', 'briefing'), false);
  assert.equal(shouldUseSceneVeil('briefing', 'title'), false);
  assert.equal(shouldUseSceneVeil('playing', 'gameover'), false);
  assert.equal(shouldUseSceneVeil('playing', 'paused'), false);

  assert.equal(shouldUseSceneVeil('title', 'playing'), true);
  assert.equal(shouldUseSceneVeil('briefing', 'playing'), true);
  assert.equal(shouldUseSceneVeil('gameover', 'title'), true);
  assert.equal(shouldUseSceneVeil('gameover', 'briefing'), true);
  assert.equal(shouldUseSceneVeil('gameover', 'playing'), true);
});
