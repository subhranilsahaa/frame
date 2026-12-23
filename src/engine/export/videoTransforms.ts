import type { TransformConfig } from '../project-model/types';

/** Match the editor's source-space order: crop, resize, flip, rotate,
 * then contain the transformed clip within the requested output canvas. */
export function buildVideoTransformFilters(transform: TransformConfig, width: number, height: number): string[] {
  const filters: string[] = [];
  const crop = transform.crop;
  if (crop && [crop.x, crop.y, crop.width, crop.height].every(Number.isFinite)) {
    const x = Math.max(0, Math.min(0.999999, crop.x));
    const y = Math.max(0, Math.min(0.999999, crop.y));
    const w = Math.max(0.000001, Math.min(1 - x, crop.width));
    const h = Math.max(0.000001, Math.min(1 - y, crop.height));
    filters.push(
      `crop=w='max(1,round(iw*${w}))':h='max(1,round(ih*${h}))':x='round(iw*${x})':y='round(ih*${y})':exact=1`
    );
  }
  if (transform.resizeWidth && transform.resizeHeight) {
    filters.push(`scale=${Math.max(1, Math.round(transform.resizeWidth))}:${Math.max(1, Math.round(transform.resizeHeight))},setsar=1`);
  }
  if (transform.flipX) filters.push('hflip');
  if (transform.flipY) filters.push('vflip');
  const rotation = ((transform.rotateDeg % 360) + 360) % 360;
  if (rotation === 90) filters.push('transpose=1');
  else if (rotation === 180) filters.push('hflip,vflip');
  else if (rotation === 270) filters.push('transpose=2');
  else if (rotation && Number.isFinite(rotation)) {
    const angle = (rotation * Math.PI / 180).toFixed(8);
    filters.push(`rotate=${angle}:ow=ceil(rotw(${angle})):oh=ceil(roth(${angle})):c=black`);
  }
  filters.push(
    `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
    'setsar=1'
  );
  return filters;
}
