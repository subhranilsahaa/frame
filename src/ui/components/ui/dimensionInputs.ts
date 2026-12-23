interface Dimensions {
  width: number;
  height: number;
}

/** Scale both axes together, including when the dependent axis hits a limit. */
export function editDimensions(
  current: Dimensions, axis: 'width' | 'height', requested: number, ratio: number | null,
  min: number, maxWidth: number, maxHeight: number,
): Dimensions {
  const clamp = (v: number, max: number) => Math.max(min, Math.min(max, Math.round(v)));
  if (ratio === null || !Number.isFinite(ratio) || ratio <= 0) {
    return { width: current.width, height: current.height, [axis]: clamp(requested, axis === 'width' ? maxWidth : maxHeight) };
  }
  const desiredWidth = axis === 'width' ? requested : requested * ratio;
  const lower = Math.max(min, min * ratio);
  const upper = Math.min(maxWidth, maxHeight * ratio);
  // Extreme source ratios may be impossible within both axis limits.
  const width = Math.max(Math.min(lower, upper), Math.min(upper, desiredWidth));
  return { width: clamp(width, maxWidth), height: clamp(width / ratio, maxHeight) };
}
