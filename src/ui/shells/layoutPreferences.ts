import type { EditorMode } from '@api';

export const DEFAULT_SPLIT: Record<EditorMode, number> = { photo: 75, video: 56, audio: 46 };

export function readSplitPreferences(raw: string | null): Record<EditorMode, number> {
  const defaults = { ...DEFAULT_SPLIT };
  if (!raw) return defaults;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return defaults;
    const values = parsed as Record<string, unknown>;
    for (const mode of Object.keys(defaults) as EditorMode[]) {
      const value = values[mode];
      if (typeof value === 'number' && Number.isFinite(value)) {
        defaults[mode] = Math.max(25, Math.min(82, value));
      }
    }
  } catch {
    // Corrupted preferences must never prevent opening the editor.
  }
  return defaults;
}
