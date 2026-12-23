import type { ExportConfig, Project, StageGeometry, TransformConfig } from '../engine/project-model/types';

export function computeAspectDimensions(
  srcW: number,
  srcH: number,
  maxDim: number
): { width: number; height: number } {
  if (srcW <= 0 || srcH <= 0) return { width: 1, height: 1 };
  const largest = Math.max(srcW, srcH);
  if (largest <= maxDim) return { width: Math.round(srcW), height: Math.round(srcH) };
  const scale = maxDim / largest;
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

export function transformSizes(srcWidth: number, srcHeight: number, transform: TransformConfig, applyCrop = true) {
  const cropW = applyCrop && transform.crop ? Math.max(1, Math.round(srcWidth * transform.crop.width)) : srcWidth;
  const cropH = applyCrop && transform.crop ? Math.max(1, Math.round(srcHeight * transform.crop.height)) : srcHeight;
  const width = transform.resizeWidth && transform.resizeWidth > 0 ? transform.resizeWidth : cropW;
  const height = transform.resizeHeight && transform.resizeHeight > 0 ? transform.resizeHeight : cropH;
  const angle = (((transform.rotateDeg % 360) + 360) % 360) * Math.PI / 180;
  const sin = Math.abs(Math.sin(angle));
  const cos = Math.abs(Math.cos(angle));
  // Avoid floating-point drift at right angles.
  const rotatedWidth = width * cos + height * sin;
  const rotatedHeight = width * sin + height * cos;
  return { width, height, rotatedWidth, rotatedHeight };
}

export function getTransformedDimensions(
  srcWidth: number,
  srcHeight: number,
  transform: TransformConfig,
  maxCanvasDim: number
): { width: number; height: number } {
  const { rotatedWidth, rotatedHeight } = transformSizes(srcWidth, srcHeight, transform);
  return computeAspectDimensions(Math.ceil(rotatedWidth - 1e-8), Math.ceil(rotatedHeight - 1e-8), maxCanvasDim);
}

/** Stage zoom is a CSS-pixel/source-pixel ratio; Fit and Fill follow the viewport. */
export function computeStageViewport(
  cw: number, ch: number, mediaW: number, mediaH: number,
  zoom: StageGeometry['zoom'], panX: number, panY: number, fitPadding = 0
): Pick<StageGeometry, 'mediaRect' | 'effectiveZoom' | 'panX' | 'panY'> {
  const fit = Math.min(Math.max(1, cw - 2 * fitPadding) / Math.max(1, mediaW), Math.max(1, ch - 2 * fitPadding) / Math.max(1, mediaH));
  const fill = Math.max(cw / Math.max(1, mediaW), ch / Math.max(1, mediaH));
  const effectiveZoom = zoom === 'fit' ? fit : zoom === 'fill' ? fill : Math.max(0.01, Math.min(8, Number.isFinite(zoom) ? zoom : fit));
  const width = mediaW * effectiveZoom;
  const height = mediaH * effectiveZoom;
  const limitX = Math.max(0, (width - cw) / 2);
  const limitY = Math.max(0, (height - ch) / 2);
  const safePanX = limitX === 0 ? 0 : Math.max(-limitX, Math.min(limitX, Number.isFinite(panX) ? panX : 0));
  const safePanY = limitY === 0 ? 0 : Math.max(-limitY, Math.min(limitY, Number.isFinite(panY) ? panY : 0));
  return {
    mediaRect: { x: (cw - width) / 2 + safePanX, y: (ch - height) / 2 + safePanY, width, height },
    effectiveZoom,
    panX: safePanX,
    panY: safePanY,
  };
}

/** Keep the chosen export long edge while following the video canvas ratio. */
export function alignVideoExportConfig(config: ExportConfig, project: Pick<Project, 'mode' | 'width' | 'height'>): ExportConfig {
  if (project.mode !== 'video') return config;
  const longEdge = Math.max(config.width, config.height);
  const scale = longEdge / Math.max(1, project.width, project.height);
  return {
    ...config,
    width: Math.max(2, 2 * Math.round(project.width * scale / 2)),
    height: Math.max(2, 2 * Math.round(project.height * scale / 2)),
  };
}
