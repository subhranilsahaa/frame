import { describe, expect, it } from 'vitest';
import { createFixtureApiRuntime, getClipDurationSec, type Clip } from '@api';
import { createRealApiRuntime } from '../../src/api/realRuntime';
import { addClipToProject, moveClipInProject, trimClipInProject } from '../../src/engine/project-model/mutators';
import { trimWithinTrack } from '../../src/shared/timelineGeometry';

describe('Timeline edit integrity', () => {
  it('rejects incompatible tracks, invalid positions and explicit overlaps instead of silently relocating media', () => {
    const rt = createFixtureApiRuntime('loaded-video-small');
    try {
      const project = rt.getProject();
      const audio = rt.getMediaLibrary().items.find((item) => item.kind === 'audio')!;
      const video = rt.getMediaLibrary().items.find((item) => item.kind === 'video')!;
      const videoTrack = project.trackOrder.find((id) => project.tracksById[id]?.kind === 'video')!;
      const occupying = project.clipsById[project.tracksById[videoTrack]!.clipIds[0]!]!;
      expect(addClipToProject(project, audio, { trackId: videoTrack }).error).toContain('incompatible');
      expect(addClipToProject(project, video, { trackId: 'missing' }).error).toContain('not found');
      expect(addClipToProject(project, video, { trackId: videoTrack, startSec: -1 }).error).toContain('Invalid');
      expect(addClipToProject(project, video, { trackId: videoTrack, startSec: occupying.startSec }).error).toContain('overlap');
      expect(moveClipInProject(project, occupying.id, videoTrack, NaN, { snapping: false, pixelsPerSecond: 60, playheadSec: 0 }).error).toContain('Invalid');
      expect(trimClipInProject(project, occupying.id, 'out', { newTimeSec: NaN }).error).toContain('Invalid');
    } finally { rt.dispose(); }
  });

  it('clamps trim expansion at neighboring clips and zero, preserving speed-adjusted timing', () => {
    const rt = createFixtureApiRuntime('loaded-video-small');
    try {
      const base = Object.values(rt.getProject().clipsById)[0]!;
      const clip: Clip = { ...base, id: 'target', startSec: 4, trimInSec: 2, trimOutSec: 6, speed: 2, sourceDurationSec: 12 };
      const previous: Clip = { ...base, id: 'prev', startSec: 0, trimInSec: 0, trimOutSec: 3.5, speed: 1 };
      const next: Clip = { ...base, id: 'next', startSec: 7, trimInSec: 0, trimOutSec: 3, speed: 1 };
      const left = trimWithinTrack(clip, [previous, next], 'in', 0)!;
      expect(left.startSec).toBeCloseTo(3.5);
      expect(left.trimInSec).toBeCloseTo(1);
      expect(left.startSec + getClipDurationSec(left)).toBeCloseTo(6);
      const right = trimWithinTrack(clip, [previous, next], 'out', 12)!;
      expect(right.trimOutSec).toBeCloseTo(8);
      expect(right.startSec + getClipDurationSec(right)).toBeCloseTo(7);
      const atZero = trimWithinTrack({ ...clip, startSec: 0 }, [], 'in', 0)!;
      expect(atZero.startSec).toBe(0);
      expect(atZero.trimInSec).toBe(clip.trimInSec);
    } finally { rt.dispose(); }
  });

  it('protects locked clips and prevents detach or speed changes from creating overlap in the real engine', async () => {
    const rt = createRealApiRuntime();
    try {
      await rt.dispatch({ id: 'importFiles', args: { files: [
        new File(['video'], 'sample.mp4', { type: 'video/mp4' }),
        new File(['audio'], 'sample.wav', { type: 'audio/wav' }),
      ] } });
      const media = rt.getMediaLibrary().items;
      const video = media.find((item) => item.kind === 'video')!;
      const audio = media.find((item) => item.kind === 'audio')!;
      await rt.dispatch({ id: 'addClipToTimeline', args: { mediaId: video.id } });
      const first = rt.getSelection().primaryId!;
      const trackId = rt.getProject().clipsById[first]!.trackId;
      await rt.dispatch({ id: 'addClipToTimeline', args: { mediaId: video.id } });
      expect((await rt.dispatch({ id: 'setClipProperty', args: { clipId: first, property: 'speed', value: 0.5 } })).ok).toBe(false);
      await rt.dispatch({ id: 'selectItems', args: { ids: [first], itemType: 'clip' } });
      await rt.dispatch({ id: 'setTrackFlag', args: { trackId, flag: 'locked', value: true } });
      expect((await rt.dispatch({ id: 'deleteSelection' })).ok).toBe(false);
      expect(rt.getProject().clipsById[first]).toBeDefined();
      await rt.dispatch({ id: 'setTrackFlag', args: { trackId, flag: 'locked', value: false } });
      await rt.dispatch({ id: 'addClipToTimeline', args: { mediaId: audio.id } });
      const occupied = rt.getProject().clipsById[rt.getSelection().primaryId!]!.trackId;
      const detached = await rt.dispatch({ id: 'detachAudioFromClip', args: { clipId: first } });
      expect(detached.ok).toBe(true);
      const audioClip = Object.values(rt.getProject().clipsById).find((c) => c.name.endsWith('(Audio)'))!;
      expect(audioClip.trackId).not.toBe(occupied);
      expect(rt.getProject().tracksById[audioClip.trackId]?.clipIds).toContain(audioClip.id);
    } finally { rt.dispose(); }
  });
});
