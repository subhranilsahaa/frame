import type { Clip } from '../engine/project-model/types';

function duration(clip: Clip): number {
  return Math.max(0.05, clip.trimOutSec - clip.trimInSec) / Math.max(0.1, clip.speed || 1);
}

/** Keep the opposite edge fixed and stop extension at the track boundary or
 * adjacent clip. The source and timeline ranges must agree, including speed. */
export function trimWithinTrack(clip: Clip, neighbors: readonly Clip[], edge: 'in' | 'out', proposed: number): Clip | null {
  if (!Number.isFinite(proposed) || !Number.isFinite(clip.speed) || clip.speed <= 0) return null;
  const others = neighbors.filter((c) => c.id !== clip.id);
  const minimumSourceDuration = Math.min(0.1, clip.trimOutSec - clip.trimInSec);
  if (edge === 'in') {
    const previousEnd = others.filter((c) => c.startSec < clip.startSec)
      .reduce((end, c) => Math.max(end, c.startSec + duration(c)), 0);
    const min = Math.max(0, clip.trimInSec + (previousEnd - clip.startSec) * clip.speed);
    const max = clip.trimOutSec - minimumSourceDuration;
    if (max < min) return null;
    const trimInSec = Math.max(min, Math.min(max, proposed));
    return { ...clip, trimInSec, startSec: Math.max(0, clip.startSec + (trimInSec - clip.trimInSec) / clip.speed) };
  }
  const nextStart = others.filter((c) => c.startSec >= clip.startSec)
    .reduce((start, c) => Math.min(start, c.startSec), Infinity);
  const max = Math.min(clip.sourceDurationSec, clip.trimInSec + (nextStart - clip.startSec) * clip.speed);
  const min = clip.trimInSec + minimumSourceDuration;
  if (max < min) return null;
  return { ...clip, trimOutSec: Math.max(min, Math.min(max, proposed)) };
}
