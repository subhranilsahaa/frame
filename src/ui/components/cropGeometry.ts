import type { StageRect } from '@api';

/** Resize against the opposite corner/edge, or keep the perpendicular axis
 * centered for a side handle. All coordinates are in source-display pixels. */
export function resizeCropRect(
  initial: StageRect, bounds: StageRect, handle: string, dx: number, dy: number, ratio: number | null
): StageRect {
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const br = bounds.x + bounds.width;
  const bb = bounds.y + bounds.height;
  const ir = initial.x + initial.width;
  const ib = initial.y + initial.height;
  if (handle === 'move') {
    return { ...initial,
      x: clamp(initial.x + dx, bounds.x, br - initial.width),
      y: clamp(initial.y + dy, bounds.y, bb - initial.height),
    };
  }
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.includes('n');
  const south = handle.includes('s');
  const horizontal = west || east;
  const vertical = north || south;
  const cx = initial.x + initial.width / 2;
  const cy = initial.y + initial.height / 2;
  const anchorX = west ? ir : east ? initial.x : cx;
  const anchorY = north ? ib : south ? initial.y : cy;
  const maxW = west ? anchorX - bounds.x : east ? br - anchorX : 2 * Math.min(cx - bounds.x, br - cx);
  const maxH = north ? anchorY - bounds.y : south ? bb - anchorY : 2 * Math.min(cy - bounds.y, bb - cy);
  const proposedW = initial.width + (west ? -dx : east ? dx : 0);
  const proposedH = initial.height + (north ? -dy : south ? dy : 0);
  let width = clamp(proposedW, Math.min(12, maxW), maxW);
  let height = clamp(proposedH, Math.min(12, maxH), maxH);

  if (ratio && ratio > 0) {
    const maximum = Math.max(0, Math.min(maxW, maxH * ratio));
    const minimum = Math.min(maximum, Math.max(12, 12 * ratio));
    // For a corner, use whichever axis the pointer moves most relative to
    // the aspect ratio; for a side, use exactly that side's movement.
    const requested = horizontal && vertical
      ? Math.abs(dx) >= Math.abs(dy * ratio) ? proposedW : proposedH * ratio
      : horizontal ? proposedW : proposedH * ratio;
    width = clamp(requested, minimum, maximum);
    height = width / ratio;
  }

  return {
    x: west ? anchorX - width : east ? anchorX : cx - width / 2,
    y: north ? anchorY - height : south ? anchorY : cy - height / 2,
    width,
    height,
  };
}
