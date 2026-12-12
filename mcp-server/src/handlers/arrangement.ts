/**
 * play_scenes: launch scenes one after another on the bar, optionally recording
 * the master output and/or the arranger timeline. Bitwig only.
 *
 * Assumes 4/4 and the default launch quantization of one bar.
 */

import { HandlerContext, ToolResult, successResult, errorResult } from './types.js';

const BEATS_PER_BAR = 4;
const MAX_BEATS = 4096;

interface Info {
  isMasterRecording: boolean;
  isRecording: boolean;
  isPlaying: boolean;
  playbackPosition: number;
  bpm: number;
}

export async function handlePlayScenes(ctx: HandlerContext): Promise<ToolResult> {
  const { dawManager, daw, args, config } = ctx;
  const scenes = args.scenes as Array<{ scene: number; bars: number }> | undefined;
  const recordMaster = args.recordMaster === true;
  const recordArranger = args.recordArranger === true;
  const tailSeconds = typeof args.tailSeconds === 'number' ? Math.min(Math.max(args.tailSeconds, 0), 30) : 3;

  if (!Array.isArray(scenes) || scenes.length === 0 ||
      !scenes.every(s => Number.isInteger(s?.scene) && s.scene >= 1 && Number.isInteger(s?.bars) && s.bars >= 1)) {
    return errorResult('play_scenes needs scenes: [{scene, bars}], both whole numbers from 1');
  }
  const totalBeats = scenes.reduce((sum, s) => sum + s.bars * BEATS_PER_BAR, 0);
  if (totalBeats > MAX_BEATS) {
    return errorResult(`play_scenes plays at most ${MAX_BEATS / BEATS_PER_BAR} bars per call`);
  }

  const send = (method: string, params: Record<string, unknown> = {}) => dawManager.send(method, params, daw);
  const info = async () => await send('project.getInfo') as Info;
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  const settle = () => wait(config.mcp.selectionDelayMs);

  try {
    const before = await info();
    if (before.isMasterRecording || before.isRecording) {
      return errorResult('A recording is already running; stop it first');
    }
    const deadline = Date.now() + (totalBeats + 2 * BEATS_PER_BAR) * 60000 / before.bpm + 15000;

    const until = async (beat: number) => {
      for (;;) {
        const now = await info();
        if (now.playbackPosition >= beat) return;
        if (Date.now() > deadline) throw new Error('Timed out waiting for the song position');
        await wait(40);
      }
    };

    try {
      await send('transport.stop');
      if (recordArranger) {
        await send('transport.disarmAll');
        await send('transport.setPosition', { beats: 0 });
        await settle();
        await send('transport.toggleRecord');
        await settle();
        if (!(await info()).isRecording) throw new Error('Arranger recording did not start');
      }
      if (recordMaster) {
        await send('project.masterRecording', { action: 'start' });
        await settle();
        if (!(await info()).isMasterRecording) throw new Error('Master recording did not start');
      }

      await send('transport.play');
      await settle();
      let boundary = (Math.floor((await info()).playbackPosition / BEATS_PER_BAR) + 1) * BEATS_PER_BAR;
      const startBeat = boundary;

      for (let i = 0; i < scenes.length; i++) {
        if (i === 0) {
          await send('clip.launchScene', { sceneIndex: scenes[0].scene - 1 });
        }
        boundary += scenes[i].bars * BEATS_PER_BAR;
        // Quantization is one bar: fire inside the last bar of the section.
        await until(boundary - 2.5);
        if (i + 1 < scenes.length) {
          await send('clip.launchScene', { sceneIndex: scenes[i + 1].scene - 1 });
        }
      }
      await until(boundary);

      return successResult({
        success: true,
        startBeat,
        endBeat: boundary,
        recordedMaster: recordMaster,
        recordedArranger: recordArranger
      });
    } finally {
      await send('transport.stop');
      if (recordArranger) {
        if ((await info()).isRecording) await send('transport.toggleRecord');
        await send('transport.returnToArrangement');
      }
      if (recordMaster) {
        await wait(tailSeconds * 1000);
        await send('project.masterRecording', { action: 'stop' });
      }
    }
  } catch (error) {
    return errorResult(error instanceof Error ? error.message : String(error));
  }
}
