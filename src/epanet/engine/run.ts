// Runs an EPANET model in the browser, in a thread of its own. The engine is loaded at the first run.
import { crash } from './result';
import type { RunResult } from './result';
import type { News, Order } from './worker';

export type { RunResult };
export interface RunOptions {
  /** The file name of the model, for the report. */
  name?: string;
  /** Files that the model names, by file name. The model may write the names with folders and in other capitals. */
  files?: ReadonlyMap<string, Uint8Array>;
  /** The share of the run that is done, from 0 to 1: the hydraulics first, then the water quality. */
  onProgress?: (share: number) => void;
  /** Stops the run. The promise then fails with the signal's reason. */
  signal?: AbortSignal;
}

/** Every answer of the engine is a result, a crash too. Only an abort makes the promise fail. */
export function runModel(inp: string, { name, files, onProgress, signal }: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    const stop = (): void => {
      worker.terminate();
      signal?.removeEventListener('abort', abort);
    };
    const abort = (): void => {
      stop();
      reject(signal?.reason);
    };
    const finish = (result: RunResult): void => {
      stop();
      resolve(result);
    };
    signal?.addEventListener('abort', abort);
    worker.addEventListener('message', ({ data }: MessageEvent<News>) => {
      if ('share' in data) onProgress?.(data.share);
      else finish(data.result);
    });
    // The worker's script did not load, or the browser stopped it.
    worker.addEventListener('error', (event) => {
      event.preventDefault();
      finish(crash(event.message ?? ''));
    });
    worker.postMessage({ inp, name, files } satisfies Order);
  });
}
