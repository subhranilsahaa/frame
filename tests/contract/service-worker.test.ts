// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
const scope = 'https://example.com/frame/';
const key = (input: string | { url: string }) => typeof input === 'string' ? input : input.url;

function setup() {
  const handlers = new Map<string, (event: never) => void>();
  const entries = new Map<string, Response>();
  const cache = {
    addAll: vi.fn(async () => {}),
    match: vi.fn(async (input: string | { url: string }) => entries.get(key(input))?.clone()),
    put: vi.fn(async (input: string | { url: string }, response: Response) => {
      entries.set(key(input), response.clone());
    }),
  };
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => [
      'unrelated-app-cache',
      'frame-editor-shell:/other-frame/:old',
      'frame-editor-shell:/frame/:old',
      'frame-editor-shell:/frame/:2026-12-23-v3',
    ]),
    delete: vi.fn(async () => true),
  };
  const fetch = vi.fn(async () =>
    new Response('<!doctype html>online', { headers: { 'content-type': 'text/html' } })
  );
  const claim = vi.fn(async () => {});
  runInNewContext(source, {
    self: {
      registration: { scope },
      clients: { claim },
      addEventListener: (type: string, handler: (event: never) => void) => handlers.set(type, handler),
    },
    caches,
    fetch,
    URL,
    Response,
  });

  async function dispatch(type: string, request?: { url: string; method: string; mode?: string }) {
    const pending: Promise<unknown>[] = [];
    let response: Promise<Response> | undefined;
    handlers.get(type)!({
      request,
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
      respondWith: (promise: Promise<Response>) => { response = promise; },
    } as never);
    const result = await response;
    await Promise.all(pending);
    return result;
  }

  return { cache, caches, fetch, claim, dispatch, entries };
}

describe('Frame service worker cache isolation', () => {
  it('only deletes obsolete caches belonging to its own registration scope', async () => {
    const { caches, claim, dispatch } = setup();
    await dispatch('activate');
    expect(caches.delete).toHaveBeenCalledTimes(1);
    expect(caches.delete).toHaveBeenCalledWith('frame-editor-shell:/frame/:old');
    expect(claim).toHaveBeenCalledOnce();
  });

  it('precaches the shell and manifest icons against the registration scope', async () => {
    const { cache, dispatch } = setup();
    await dispatch('install');
    expect(cache.addAll).toHaveBeenCalledWith(expect.arrayContaining([
      scope + 'index.html',
      scope + 'icon-maskable.png',
    ]));
  });

  it('does not overwrite the offline shell with a server error', async () => {
    const { fetch, entries, dispatch, cache } = setup();
    entries.set(scope + 'index.html', new Response('cached shell'));
    fetch.mockResolvedValueOnce(new Response('unavailable', {
      status: 503,
      headers: { 'content-type': 'text/html' },
    }));
    const online = await dispatch('fetch', { url: scope + '?home=1', method: 'GET', mode: 'navigate' });
    expect(online?.status).toBe(503);
    expect(cache.put).not.toHaveBeenCalled();
    fetch.mockRejectedValueOnce(new Error('offline'));
    const offline = await dispatch('fetch', { url: scope + '?home=1', method: 'GET', mode: 'navigate' });
    expect(await offline?.text()).toBe('cached shell');
  });

  it('stores successful navigation responses as a single scoped fallback', async () => {
    const { cache, dispatch } = setup();
    await dispatch('fetch', { url: scope + '?fixture=example', method: 'GET', mode: 'navigate' });
    expect(cache.put).toHaveBeenCalledWith(scope + 'index.html', expect.any(Response));
  });

  it('does not intercept assets outside its own path', async () => {
    const { cache, dispatch } = setup();
    expect(await dispatch('fetch', { url: 'https://example.com/other/assets/app.js', method: 'GET' })).toBeUndefined();
    expect(cache.match).not.toHaveBeenCalled();
  });

  it('falls back to the network if Cache Storage is unavailable', async () => {
    const { caches, dispatch } = setup();
    caches.open.mockRejectedValueOnce(new Error('storage unavailable'));
    const response = await dispatch('fetch', { url: scope, method: 'GET', mode: 'navigate' });
    expect(response?.ok).toBe(true);
  });

  it('does not cache SPA HTML in place of a missing bundle', async () => {
    const { cache, dispatch } = setup();
    await dispatch('fetch', { url: scope + 'assets/missing.js', method: 'GET' });
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('provides an explicit offline response when the shell is unavailable', async () => {
    const { fetch, dispatch } = setup();
    fetch.mockRejectedValueOnce(new Error('offline'));
    const response = await dispatch('fetch', { url: scope, method: 'GET', mode: 'navigate' });
    expect(response?.status).toBe(503);
  });
});
