import { test } from 'node:test';
import assert from 'node:assert/strict';

import { handlePlayScenes } from './arrangement.js';

/** A transport that advances two beats per getInfo while playing. */
function fakeDaw(overrides: Record<string, unknown> = {}) {
  const state = { isMasterRecording: false, isRecording: false, isPlaying: false, playbackPosition: 0, bpm: 174, ...overrides };
  const calls: Array<{ method: string; params?: any }> = [];
  const send = async (method: string, params?: any) => {
    calls.push({ method, params });
    if (method === 'transport.play') state.isPlaying = true;
    if (method === 'transport.stop') state.isPlaying = false;
    if (method === 'transport.toggleRecord') state.isRecording = !state.isRecording;
    if (method === 'project.masterRecording') state.isMasterRecording = params.action === 'start';
    if (method === 'project.getInfo') {
      if (state.isPlaying) state.playbackPosition += 2;
      return { ...state };
    }
    return {};
  };
  const ctx = (args: Record<string, unknown>) => ({
    dawManager: { send } as any,
    config: { mcp: { selectionDelayMs: 0 } } as any,
    daw: 'bitwig' as const,
    args: { tailSeconds: 0, ...args }
  });
  return { state, calls, ctx };
}

test('play_scenes launches the scenes in order and leaves nothing recording', async () => {
  const { state, calls, ctx } = fakeDaw();
  const result = await handlePlayScenes(ctx({
    scenes: [{ scene: 4, bars: 2 }, { scene: 5, bars: 1 }], recordMaster: true, recordArranger: true
  }));

  assert.equal(result.isError, undefined);
  assert.deepEqual(calls.filter(c => c.method === 'clip.launchScene').map(c => c.params.sceneIndex), [3, 4]);
  assert.equal(state.isRecording, false);
  assert.equal(state.isMasterRecording, false);
  assert.equal(calls.some(c => c.method === 'transport.returnToArrangement'), true);
});

test('play_scenes refuses to start over a running recording', async () => {
  const { calls, ctx } = fakeDaw({ isRecording: true });
  const result = await handlePlayScenes(ctx({ scenes: [{ scene: 1, bars: 1 }] }));

  assert.equal(result.isError, true);
  assert.equal(calls.some(c => c.method === 'transport.play'), false);
});
