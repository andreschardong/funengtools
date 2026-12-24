// The engine's own thread. run.ts starts one for every run and ends it afterwards.
import { runCore } from './core';
import type { Files } from './core';
import { crash, wordsOf } from './result';
import type { RunResult } from './result';

export interface Order { inp: string; name: string | undefined; files: Files | undefined }
export type News = { share: number } | { result: RunResult };

const tell = (news: News, transfer: Transferable[] = []): void => self.postMessage(news, { transfer });

self.addEventListener('message', async ({ data: { inp, name, files } }: MessageEvent<Order>) => {
  const result = await runCore(inp, { files, name, onProgress: (share) => tell({ share }) }).catch((error: unknown) => crash(wordsOf(error)));
  tell({ result }, result.output ? [result.output] : []);
}, { once: true });
