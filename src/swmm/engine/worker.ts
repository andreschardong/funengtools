// The engine's own thread. run.ts starts one for every run and ends it afterwards, or keeps a few for a search, which gives
// each its next run when it is done with the last.
import { runCore } from './core';
import type { Files } from './core';
import { crash, wordsOf } from './result';
import type { RunResult } from './result';

export interface Order { inp: string; files: Files | undefined }
export type News = { share: number } | { result: RunResult };

const tell = (news: News, transfer: Transferable[] = []): void => self.postMessage(news, { transfer });

self.addEventListener('message', async ({ data: { inp, files } }: MessageEvent<Order>) => {
  const result = await runCore(inp, files, (share) => tell({ share })).catch((error: unknown) => crash(wordsOf(error)));
  tell({ result }, result.output ? [result.output] : []);
});
