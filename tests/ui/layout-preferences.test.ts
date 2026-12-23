import { describe, it, expect } from 'vitest';
import { readSplitPreferences, DEFAULT_SPLIT } from '../../src/ui/shells/layoutPreferences';

describe('Saved desktop layout', () => {
  it.each([null, 'null', '[]', '{}', '{', '"broken"', '0'])('falls back for invalid stored data %s', (raw) => {
    expect(readSplitPreferences(raw)).toEqual(DEFAULT_SPLIT);
  });
  it('retains valid values, clamps out-of-range numbers and rejects nonnumbers', () => {
    expect(readSplitPreferences('{"photo":100,"video":-20,"audio":45.5}')).toEqual({ photo:82,video:25,audio:45.5 });
    expect(readSplitPreferences('{"photo":"abc","video":null,"audio":1e309}')).toEqual(DEFAULT_SPLIT);
  });
});
