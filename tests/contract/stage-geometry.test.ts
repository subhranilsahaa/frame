import { describe, expect, it } from 'vitest';
import { createFixtureApiRuntime } from '@api';
import { computeStageViewport } from '../../src/engine/project-model/math';

describe('Preview zoom and pan', () => {
  it('distinguishes Fit, Fill and actual media pixel percentages', () => {
    expect(computeStageViewport(800, 600, 1600, 900, 'fit', 0, 0)).toMatchObject({
      effectiveZoom: 0.5, mediaRect: { x: 0, y: 75, width: 800, height: 450 },
    });
    expect(computeStageViewport(800, 600, 1600, 900, 1, 0, 0)).toMatchObject({
      effectiveZoom: 1, mediaRect: { x: -400, y: -150, width: 1600, height: 900 },
    });
    expect(computeStageViewport(800, 600, 1600, 900, 'fill', 0, 0).mediaRect.height).toBeCloseTo(600);
  });

  it('constrains panning to image edges, including resized viewports', () => {
    const zoomed = computeStageViewport(800, 600, 1600, 900, 1, 9999, -9999);
    expect(zoomed.panX).toBe(400);
    expect(zoomed.panY).toBe(-150);
    const fit = computeStageViewport(800, 600, 1600, 900, 'fit', 400, -150);
    expect(fit.panX).toBe(0);
    expect(fit.panY).toBe(0);
  });

  it('keeps fixture command geometry aligned with real zoom semantics', async () => {
    const runtime = createFixtureApiRuntime('loaded-video-small');
    try {
      await runtime.dispatch({ id: 'setStageZoom', args: { zoom: '100%' } });
      expect(runtime.getStageGeometry().effectiveZoom).toBe(1);
      expect(runtime.getStageGeometry().zoom).toBe(1);
      await runtime.dispatch({ id: 'setStagePan', args: { x: 99999, y: 99999 } });
      const zoomed = runtime.getStageGeometry();
      expect(zoomed.mediaRect.x).toBeCloseTo(0);
      expect(zoomed.mediaRect.y).toBeCloseTo(0);
      await runtime.dispatch({ id: 'setStageZoom', args: { zoom: 'fit' } });
      expect(runtime.getStageGeometry().panX).toBe(0);
      expect(runtime.getStageGeometry().panY).toBe(0);
    } finally {
      runtime.dispose();
    }
  });

  it('updates the canvas and export aspect together and supports undo and redo', async () => {
    const rt = createFixtureApiRuntime('loaded-video-small');
    try {
      const before = rt.getProject();
      expect((await rt.dispatch({ id: 'setCanvasSize', args: { width: 1080, height: 1920 } })).ok).toBe(true);
      expect(rt.getProject()).toMatchObject({ width: 1080, height: 1920 });
      expect(rt.getStageGeometry().mediaRect.width / rt.getStageGeometry().mediaRect.height).toBeCloseTo(9 / 16);
      expect(rt.getExport().config.width / rt.getExport().config.height).toBeCloseTo(9 / 16);
      await rt.dispatch({ id: 'undo' });
      expect(rt.getProject().width / rt.getProject().height).toBeCloseTo(before.width / before.height);
      expect(rt.getExport().config.width / rt.getExport().config.height).toBeCloseTo(before.width / before.height);
      await rt.dispatch({ id: 'redo' });
      expect(rt.getProject().width / rt.getProject().height).toBeCloseTo(9 / 16);
      expect((await rt.dispatch({ id: 'setCanvasSize', args: { width: 0, height: 1920 } })).ok).toBe(false);
    } finally {
      rt.dispose();
    }
  });

});
