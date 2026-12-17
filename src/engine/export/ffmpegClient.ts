import type { FFmpeg } from '@ffmpeg/ffmpeg';

export class LazyFFmpegClient {
  private instance: FFmpeg | null = null;
  private loadedMultiThread: boolean | null = null;

  async ensureLoaded(
    singleThreaded: boolean,
    onProgress?: (progress01: number) => void,
    signal?: AbortSignal
  ): Promise<FFmpeg> {
    if (signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    const wantMt = !singleThreaded;
    if (this.instance && this.instance.loaded && this.loadedMultiThread === wantMt) {
      return this.instance;
    }

    if (this.instance) {
      try {
        this.instance.terminate();
      } catch {
        // ignore
      }
      this.instance = null;
    }

    const [{ FFmpeg: FFmpegCtor }, { toBlobURL }] = await Promise.all([
      import('@ffmpeg/ffmpeg'),
      import('@ffmpeg/util'),
    ]);

    const ffmpeg = new FFmpegCtor();
    if (onProgress) {
      ffmpeg.on('progress', ({ progress }) => {
        onProgress(Math.max(0, Math.min(1, progress)));
      });
    }

    const basePath = wantMt ? '/ffmpeg/mt' : '/ffmpeg/st';
    const coreURL = await toBlobURL(`${basePath}/ffmpeg-core.js`, 'text/javascript');
    const wasmURL = await toBlobURL(`${basePath}/ffmpeg-core.wasm`, 'application/wasm');
    const workerURL = wantMt
      ? await toBlobURL(`${basePath}/ffmpeg-core.worker.js`, 'text/javascript')
      : undefined;

    await ffmpeg.load(
      workerURL ? { coreURL, wasmURL, workerURL } : { coreURL, wasmURL },
      { signal }
    );

    this.instance = ffmpeg;
    this.loadedMultiThread = wantMt;
    return ffmpeg;
  }

  terminate(): void {
    if (this.instance) {
      try {
        this.instance.terminate();
      } catch {
        // ignore
      }
      this.instance = null;
      this.loadedMultiThread = null;
    }
  }
}
