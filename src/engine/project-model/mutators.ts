import {
  createDefaultAdjustments,
  createDefaultTransform,
} from './defaults';
import {
  clipOverlapsAt,
  getClipEffectiveDuration,
  recomputeProjectDuration,
  snapTime,
} from './math';
import { trimWithinTrack } from '../../shared/timelineGeometry';
import { FILTER_PRESETS } from './presets';
import type {
  AdjustmentKey,
  Clip,
  CropAspectRatio,
  CropRect,
  MediaItem,
  Overlay,
  Project,
  Track,
  TrackKind,
  TransitionType,
} from './types';

export function ensurePhotoConfig(project: Project, mediaId: string) {
  const existing = project.photoConfigsByMediaId[mediaId];
  if (existing) return existing;
  return {
    mediaId,
    adjustments: createDefaultAdjustments(),
    transform: createDefaultTransform(),
  };
}

export function addTrackToProject(
  project: Project,
  kind: TrackKind,
  name?: string
): { project: Project; trackId: string } {
  const count = Object.values(project.tracksById).filter((t) => t.kind === kind).length + 1;
  const trackId = `track-${kind[0]}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const track: Track = {
    id: trackId,
    kind,
    name: name?.trim() || `${kind === 'video' ? 'Video' : kind === 'audio' ? 'Audio' : 'Overlay'} ${count}`,
    visible: true,
    muted: false,
    locked: false,
    height: kind === 'video' ? 64 : 52,
    clipIds: [],
  };

  const trackOrder = [...project.trackOrder];
  if (kind === 'video' || kind === 'overlay') {
    const firstAudioIdx = trackOrder.findIndex((id) => project.tracksById[id]?.kind === 'audio');
    if (firstAudioIdx >= 0) {
      trackOrder.splice(firstAudioIdx, 0, trackId);
    } else {
      trackOrder.push(trackId);
    }
  } else {
    trackOrder.push(trackId);
  }

  return {
    trackId,
    project: {
      ...project,
      trackOrder,
      tracksById: { ...project.tracksById, [trackId]: track },
      updatedAt: Date.now(),
      dirty: true,
    },
  };
}

export function addClipToProject(
  project: Project,
  media: MediaItem,
  options?: { trackId?: string; startSec?: number; kindOverride?: Clip['kind'] }
): { project: Project; clipId: string; error?: string } {
  const wantTrackKind: TrackKind = media.kind === 'audio' ? 'audio' : 'video';
  let targetTrackId = options?.trackId;
  if (targetTrackId && !project.tracksById[targetTrackId]) return { project, clipId: '', error: 'Destination track not found.' };
  if (!targetTrackId) {
    targetTrackId = project.trackOrder.find((id) => {
      const t = project.tracksById[id];
      return t && t.kind === wantTrackKind && !t.locked;
    });
  }
  if (!targetTrackId) {
    return { project, clipId: '', error: `No unlocked ${wantTrackKind} track available.` };
  }
  const track = project.tracksById[targetTrackId]!;
  if (track.locked) {
    return { project, clipId: '', error: `Track "${track.name}" is locked.` };
  }
  if (track.kind !== wantTrackKind) return { project, clipId: '', error: 'Cannot add media to an incompatible track type.' };

  const sourceDur = media.kind === 'photo' ? 5 : Math.max(0.5, media.durationSec ?? 5);
  const existingTrackClips = track.clipIds
    .map((id) => project.clipsById[id])
    .filter((c): c is Clip => Boolean(c));

  let startSec = options?.startSec;
  if (startSec === undefined) {
    startSec = existingTrackClips.reduce(
      (max, c) => Math.max(max, c.startSec + getClipEffectiveDuration(c)),
      0
    );
  }

  if (!Number.isFinite(startSec) || startSec < 0) return { project, clipId: '', error: 'Invalid timeline position.' };
  const overlap = clipOverlapsAt(existingTrackClips, startSec, sourceDur);
  if (overlap.overlaps) return { project, clipId: '', error: 'Clips cannot overlap on the same track.' };

  const clipId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const clip: Clip = {
    id: clipId,
    trackId: targetTrackId,
    mediaId: media.id,
    kind: options?.kindOverride ?? (media.kind === 'audio' ? 'audio' : media.kind === 'photo' ? 'photo' : 'video'),
    name: media.name,
    startSec,
    trimInSec: 0,
    trimOutSec: sourceDur,
    sourceDurationSec: sourceDur,
    speed: 1,
    volume: 1,
    muted: false,
    fadeInSec: 0,
    fadeOutSec: 0,
    opacity: 1,
    adjustments: createDefaultAdjustments(),
    transform: createDefaultTransform(),
    transitionIn: { type: 'none', durationSec: 0 },
    transitionOut: { type: 'none', durationSec: 0 },
  };

  const nextProject: Project = {
    ...project,
    tracksById: {
      ...project.tracksById,
      [targetTrackId]: {
        ...track,
        clipIds: [...track.clipIds, clipId],
      },
    },
    clipsById: {
      ...project.clipsById,
      [clipId]: clip,
    },
    updatedAt: Date.now(),
    dirty: true,
  };
  nextProject.durationSec = recomputeProjectDuration(nextProject);
  return { project: nextProject, clipId };
}

export function moveClipInProject(
  project: Project,
  clipId: string,
  targetTrackId: string | undefined,
  rawStartSec: number,
  options: { snapping: boolean; ignoreSnap?: boolean; pixelsPerSecond: number; playheadSec: number }
): { project: Project; error?: string } {
  const clip = project.clipsById[clipId];
  if (!clip) return { project, error: 'Clip not found.' };

  const sourceTrack = project.tracksById[clip.trackId];
  const destTrackId = targetTrackId ?? clip.trackId;
  const destTrack = project.tracksById[destTrackId];
  if (!sourceTrack || !destTrack) return { project, error: 'Destination track not found.' };
  if (sourceTrack.locked || destTrack.locked) {
    return { project, error: 'Track is locked.' };
  }
  const clipIsAudio = clip.kind === 'audio' || clip.kind === 'music';
  const trackIsAudio = destTrack.kind === 'audio';
  if (clipIsAudio !== trackIsAudio) {
    return { project, error: 'Cannot move clip onto an incompatible track type.' };
  }

  if (!Number.isFinite(rawStartSec)) return { project, error: 'Invalid timeline position.' };
  let startSec = Math.max(0, rawStartSec);
  if (options.snapping && !options.ignoreSnap) {
    const candidates: number[] = [0, options.playheadSec, ...project.markers.map((m) => m.timeSec)];
    for (const c of Object.values(project.clipsById)) {
      if (c.id === clipId) continue;
      candidates.push(c.startSec, c.startSec + getClipEffectiveDuration(c));
    }
    const snapped = snapTime(startSec, candidates, 8, options.pixelsPerSecond);
    startSec = snapped.snappedTimeSec;
  }

  const destClips = destTrack.clipIds
    .map((id) => project.clipsById[id])
    .filter((c): c is Clip => Boolean(c));
  const effDur = getClipEffectiveDuration(clip);
  const overlap = clipOverlapsAt(destClips, startSec, effDur, clipId);
  if (overlap.overlaps) {
    return { project, error: 'Clips cannot overlap on the same track.' };
  }

  const nextTracks = { ...project.tracksById };
  if (destTrackId !== clip.trackId) {
    nextTracks[sourceTrack.id] = {
      ...sourceTrack,
      clipIds: sourceTrack.clipIds.filter((id) => id !== clipId),
    };
    nextTracks[destTrack.id] = {
      ...destTrack,
      clipIds: [...destTrack.clipIds, clipId],
    };
  }

  const nextProject: Project = {
    ...project,
    tracksById: nextTracks,
    clipsById: {
      ...project.clipsById,
      [clipId]: {
        ...clip,
        trackId: destTrackId,
        startSec,
      },
    },
    updatedAt: Date.now(),
    dirty: true,
  };
  nextProject.durationSec = recomputeProjectDuration(nextProject);
  return { project: nextProject };
}

export function trimClipInProject(
  project: Project,
  clipId: string,
  edge: 'in' | 'out',
  args: { deltaSec?: number; newTimeSec?: number }
): { project: Project; error?: string } {
  const clip = project.clipsById[clipId];
  if (!clip) return { project, error: 'Clip not found.' };
  const track = project.tracksById[clip.trackId];
  if (track?.locked) return { project, error: `Track "${track.name}" is locked.` };

  const currentVal = edge === 'in' ? clip.trimInSec : clip.trimOutSec;
  const proposed = args.newTimeSec !== undefined ? args.newTimeSec : currentVal + (args.deltaSec ?? 0);
  const neighbors = (track?.clipIds ?? []).map((id) => project.clipsById[id]).filter((c): c is Clip => Boolean(c));
  const nextClip = trimWithinTrack(clip, neighbors, edge, proposed);
  if (!nextClip) return { project, error: 'Invalid trim range or neighboring clip blocks the trim.' };
  if (nextClip.trimInSec === clip.trimInSec && nextClip.trimOutSec === clip.trimOutSec) return { project };

  const nextProject: Project = {
    ...project,
    clipsById: { ...project.clipsById, [clipId]: nextClip },
    updatedAt: Date.now(),
    dirty: true,
  };
  nextProject.durationSec = recomputeProjectDuration(nextProject);
  return { project: nextProject };
}

export function splitClipAtTime(
  project: Project,
  clipId: string,
  playheadSec: number
): { project: Project; newClipId?: string; error?: string } {
  const clip = project.clipsById[clipId];
  if (!clip) return { project, error: 'Clip not found.' };
  const track = project.tracksById[clip.trackId];
  if (!track) return { project, error: 'Track not found.' };
  if (track.locked) return { project, error: `Track "${track.name}" is locked.` };

  const effDur = getClipEffectiveDuration(clip);
  const endSec = clip.startSec + effDur;
  if (playheadSec <= clip.startSec + 0.05 || playheadSec >= endSec - 0.05) {
    return { project, error: 'Playhead is not inside the selected clip.' };
  }

  const localSec = (playheadSec - clip.startSec) * clip.speed;
  const splitSourceSec = Number((clip.trimInSec + localSec).toFixed(3));

  const leftClip: Clip = {
    ...clip,
    trimOutSec: splitSourceSec,
  };
  const rightId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const rightClip: Clip = {
    ...structuredClone(clip),
    id: rightId,
    name: `${clip.name} (2)`,
    startSec: Number(playheadSec.toFixed(3)),
    trimInSec: splitSourceSec,
  };

  const idx = track.clipIds.indexOf(clip.id);
  const clipIds = [...track.clipIds];
  clipIds.splice(idx + 1, 0, rightId);

  const nextProject: Project = {
    ...project,
    tracksById: {
      ...project.tracksById,
      [track.id]: { ...track, clipIds },
    },
    clipsById: {
      ...project.clipsById,
      [clip.id]: leftClip,
      [rightId]: rightClip,
    },
    updatedAt: Date.now(),
    dirty: true,
  };
  nextProject.durationSec = recomputeProjectDuration(nextProject);
  return { project: nextProject, newClipId: rightId };
}

export function applyAdjustmentOnTarget(
  project: Project,
  targetId: string | null,
  key: AdjustmentKey,
  value: number
): Project | null {
  const clamped =
    key === 'blur'
      ? Math.max(0, Math.min(40, value))
      : key === 'sharpen'
        ? Math.max(0, Math.min(100, value))
        : Math.max(-100, Math.min(100, value));

  if (project.mode === 'photo' || (targetId && project.photoConfigsByMediaId[targetId]) || (targetId && targetId === project.activePhotoMediaId)) {
    const mediaId = targetId ?? project.activePhotoMediaId;
    if (!mediaId) return null;
    const prev = ensurePhotoConfig(project, mediaId);
    return {
      ...project,
      photoConfigsByMediaId: {
        ...project.photoConfigsByMediaId,
        [mediaId]: {
          ...prev,
          adjustments: { ...prev.adjustments, [key]: clamped },
        },
      },
      updatedAt: Date.now(),
      dirty: true,
    };
  }

  if (targetId && project.clipsById[targetId]) {
    const clip = project.clipsById[targetId]!;
    return {
      ...project,
      clipsById: {
        ...project.clipsById,
        [clip.id]: {
          ...clip,
          adjustments: { ...clip.adjustments, [key]: clamped },
        },
      },
      updatedAt: Date.now(),
      dirty: true,
    };
  }
  return null;
}

export function applyPresetOnTarget(
  project: Project,
  targetId: string | null,
  presetId: string,
  intensity?: number
): Project | null {
  if (!FILTER_PRESETS[presetId] && presetId !== 'none') return null;
  const val = presetId === 'none' ? null : presetId;
  const clampedInt = intensity === undefined ? undefined : Math.max(0, Math.min(100, Math.round(intensity)));
  if (project.mode === 'photo' || (targetId && targetId === project.activePhotoMediaId)) {
    const mediaId = targetId ?? project.activePhotoMediaId;
    if (!mediaId) return null;
    const prev = ensurePhotoConfig(project, mediaId);
    return {
      ...project,
      photoConfigsByMediaId: {
        ...project.photoConfigsByMediaId,
        [mediaId]: {
          ...prev,
          adjustments: {
            ...prev.adjustments,
            presetId: val,
            presetIntensity: clampedInt ?? prev.adjustments.presetIntensity ?? 100,
          },
        },
      },
      updatedAt: Date.now(),
      dirty: true,
    };
  }
  if (targetId && project.clipsById[targetId]) {
    const clip = project.clipsById[targetId]!;
    return {
      ...project,
      clipsById: {
        ...project.clipsById,
        [clip.id]: {
          ...clip,
          adjustments: {
            ...clip.adjustments,
            presetId: val,
            presetIntensity: clampedInt ?? clip.adjustments.presetIntensity ?? 100,
          },
        },
      },
      updatedAt: Date.now(),
      dirty: true,
    };
  }
  return null;
}

export function updateTransformOnTarget(
  project: Project,
  targetId: string | null,
  updater: (t: ReturnType<typeof createDefaultTransform>) => ReturnType<typeof createDefaultTransform>
): Project | null {
  if (project.mode === 'photo' || (targetId && targetId === project.activePhotoMediaId)) {
    const mediaId = targetId ?? project.activePhotoMediaId;
    if (!mediaId) return null;
    const prev = ensurePhotoConfig(project, mediaId);
    return {
      ...project,
      photoConfigsByMediaId: {
        ...project.photoConfigsByMediaId,
        [mediaId]: {
          ...prev,
          transform: updater(prev.transform),
        },
      },
      updatedAt: Date.now(),
      dirty: true,
    };
  }
  if (targetId && project.clipsById[targetId]) {
    const clip = project.clipsById[targetId]!;
    return {
      ...project,
      clipsById: {
        ...project.clipsById,
        [clip.id]: {
          ...clip,
          transform: updater(clip.transform),
        },
      },
      updatedAt: Date.now(),
      dirty: true,
    };
  }
  return null;
}

export function setCropOnTarget(
  project: Project,
  targetId: string | null,
  crop: CropRect | null,
  aspectRatio?: CropAspectRatio
): Project | null {
  return updateTransformOnTarget(project, targetId, (t) => ({
    ...t,
    crop,
    cropAspectRatio: aspectRatio ?? t.cropAspectRatio,
  }));
}

export function setTransitionOnClip(
  project: Project,
  clipId: string,
  edge: 'in' | 'out',
  type: TransitionType,
  durationSec: number
): Project | null {
  const clip = project.clipsById[clipId];
  if (!clip) return null;
  const clamped = Math.max(0, Math.min(3, durationSec));
  return {
    ...project,
    clipsById: {
      ...project.clipsById,
      [clipId]: {
        ...clip,
        transitionIn: edge === 'in' ? { type, durationSec: clamped } : clip.transitionIn,
        transitionOut: edge === 'out' ? { type, durationSec: clamped } : clip.transitionOut,
      },
    },
    updatedAt: Date.now(),
    dirty: true,
  };
}

export function addOverlayToProject(
  project: Project,
  overlay: Overlay
): Project {
  const next: Project = {
    ...project,
    overlaysById: {
      ...project.overlaysById,
      [overlay.id]: overlay,
    },
    updatedAt: Date.now(),
    dirty: true,
  };
  next.durationSec = recomputeProjectDuration(next);
  return next;
}
