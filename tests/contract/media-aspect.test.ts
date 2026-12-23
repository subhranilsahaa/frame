import { describe, expect, it, vi } from 'vitest';
import { createDefaultTransform } from '../../src/engine/project-model/defaults';
import { buildVideoTransformFilters } from '../../src/engine/export/videoTransforms';
import { getTransformedDimensions, renderTransformedMediaToContext } from '../../src/engine/workers/imageProcessing';

describe('Media aspect across preview and export', () => {
  it('expands the image bounds for arbitrary and right-angle rotations', () => {
    const base = createDefaultTransform();
    expect(getTransformedDimensions(1600, 900, { ...base, rotateDeg: 90 }, 4096)).toEqual({ width: 900, height: 1600 });
    expect(getTransformedDimensions(100, 100, { ...base, rotateDeg: 45 }, 4096)).toEqual({ width: 142, height: 142 });
    expect(getTransformedDimensions(1600, 900, { ...base, crop: { x: 0.25, y: 0, width: 0.5, height: 1 } }, 4096)).toEqual({ width: 800, height: 900 });
  });
  it('contains portrait media in a landscape output without stretching', () => {
    const ctx = {
      save: vi.fn(), clearRect: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(),
      drawImage: vi.fn(), restore: vi.fn(), filter: '',
    };
    const source = {} as CanvasImageSource;
    renderTransformedMediaToContext(ctx as unknown as CanvasRenderingContext2D, source, 900, 1600, 1920, 1080, createDefaultTransform(), null);
    expect(ctx.drawImage).toHaveBeenCalledWith(source, 0, 0, 900, 1600, -303.75, -540, 607.5, 1080);
  });
  it('crops in source space, rotates before fitting, and pads to the requested aspect', () => {
    const filters = buildVideoTransformFilters({
      ...createDefaultTransform(),
      crop: { x: 0.25, y: 0, width: 0.5, height: 1 },
      flipX: true, rotateDeg: 90,
    }, 1080, 1920);
    expect(filters[0]).toMatch(/^crop=/);
    expect(filters[1]).toBe('hflip');
    expect(filters[2]).toBe('transpose=1');
    expect(filters[3]).toContain('scale=1080:1920:force_original_aspect_ratio=decrease');
    expect(filters[4]).toBe('pad=1080:1920:(ow-iw)/2:(oh-ih)/2');
  });
});
