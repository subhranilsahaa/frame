import { describe, expect, it } from 'vitest';
import { containerRectToNormalizedCrop, type StageGeometry } from '@api';
import { resizeCropRect } from '../../src/ui/components/cropGeometry';

describe('Crop aspect and handle geometry', () => {
  const bounds = { x: 30, y: 20, width: 480, height: 270 };
  for (const ratio of [1, 4 / 3, 16 / 9, 9 / 16]) {
    it(`keeps ratio ${ratio} inside the source for every handle`, () => {
      const width = 100 * ratio;
      const initial = { x: 230 - width / 2, y: 100, width, height: 100 };
      for (const handle of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'move']) {
        for (const [dx, dy] of [[-999, -999], [999, 999], [50, -30], [-30, 50]]) {
          const result = resizeCropRect(initial, bounds, handle, dx!, dy!, ratio);
          expect(result.width / result.height).toBeCloseTo(ratio, 6);
          expect(result.x).toBeGreaterThanOrEqual(bounds.x - 0.00001);
          expect(result.y).toBeGreaterThanOrEqual(bounds.y - 0.00001);
          expect(result.x + result.width).toBeLessThanOrEqual(bounds.x + bounds.width + 0.00001);
          expect(result.y + result.height).toBeLessThanOrEqual(bounds.y + bounds.height + 0.00001);
        }
      }
    });
  }

  it('never generates an out-of-bounds normalized crop at the source edge', () => {
    const geometry = { mediaRect: bounds } as StageGeometry;
    const crop = containerRectToNormalizedCrop({ x: 510, y: 290, width: 20, height: 20 }, geometry);
    expect(crop.x + crop.width).toBeLessThanOrEqual(1);
    expect(crop.y + crop.height).toBeLessThanOrEqual(1);
    expect(crop.width).toBeGreaterThan(0);
    expect(crop.height).toBeGreaterThan(0);
  });
});
