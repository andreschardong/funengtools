// Runs a SWMM model in the browser, in a thread of its own. The engine is loaded at the first run.
import { crash } from './result';
import type { RunResult } from './result';
import type { News, Order } from './worker';

export type { RunResult };
export interface RunOptions {
  /** Files that the model names, by file name. The model may write the names with folders and in other capitals. */
  files?: ReadonlyMap<string, Uint8Array>;
  /** Results of every object in the .out file, whatever the model asks for. Without it the run is exactly SWMM's own. */
  saveAll?: boolean;
  /** The share of the simulated time that is done, from 0 to 1. */
  onProgress?: (share: number) => void;
  /** Stops the run. The promise then fails with the signal's reason. */
  signal?: AbortSignal;
}

/** SWMM reads a section again when it comes again, and its last word on what to save counts. */
export const withAllResults = (inp: string): string => `${inp.replace(/\x1a.*/s, '')}\n\n[REPORT]\nSUBCATCHMENTS ALL\nNODES ALL\nLINKS ALL\n`;

/** Every answer of the engine is a result, a crash too. Only an abort makes the promise fail. */
export function runModel(inp: string, { files, saveAll = false, onProgress, signal }: RunOptions = {}): Promise<RunResult> {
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
    worker.postMessage({ inp: saveAll ? withAllResults(inp) : inp, files } satisfies Order);
  });
}
