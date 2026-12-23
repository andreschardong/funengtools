// One run of EPA SWMM 5.2.4, from the text of a model to its report and results. It holds the thread until it is done, so
// the page runs it in a worker.
import createEngine from './swmm.mjs';
import type { Engine, EngineOptions } from './swmm.mjs';
import { crash, wordsOf } from './result';
import type { RunResult } from './result';

export type Files = ReadonlyMap<string, Uint8Array>;

/** Names that no file of a model has. */
const [INP, RPT, OUT] = ['.inp', '.rpt', '.out'];
/** How often the page hears about progress, in milliseconds. */
const EVERY = 50;
const baseName = (path: string): string => path.replace(/^.*[\\/:]/s, '');
const silent = (): void => {};

const tooLarge = (bytes: number): Error => new Error(`its results take ${Math.ceil(bytes / 1e6)} MB, and this browser has no room for them. A longer report step makes them smaller.`);

/** Room for the whole .out file from the start: no copies while it grows, and results that cannot fit stop the run now and not at its end. */
function makeRoom(engine: Engine): void {
  const { node } = engine.FS.lookupPath(OUT);
  const size = engine._engine_output_size();
  let room: Uint8Array<ArrayBuffer>;
  try {
    room = new Uint8Array(size);
  } catch {
    throw tooLarge(size);
  }
  room.set(node.contents.subarray(0, node.usedBytes));
  node.contents = room;
}
function takeOutput(engine: Engine): ArrayBuffer {
  const { contents, usedBytes } = engine.FS.lookupPath(OUT).node;
  try {
    return contents.length === usedBytes ? contents.buffer : contents.buffer.slice(0, usedBytes);
  } catch {
    throw tooLarge(usedBytes);
  }
}

/** SWMM keeps its state in global variables, so every run gets an engine of its own. */
export async function runCore(inp: string, files: Files = new Map(), onProgress: (share: number) => void = silent, options: EngineOptions = {}): Promise<RunResult> {
  const engine = await createEngine({ print: silent, printErr: silent, ...options });
  const { FS } = engine;
  const report = (): string => {
    try {
      // SWMM writes the ³ of ft³ as one Windows character, which is no UTF-8. Everything else is.
      return new TextDecoder().decode(FS.readFile(RPT)).replaceAll('\ufffd', '³');
    } catch {
      return '';
    }
  };
  FS.mkdir('/model');
  FS.chdir('/model');
  for (const [name, bytes] of files) FS.writeFile(baseName(name), bytes);
  FS.writeFile(INP, inp);

  const start = performance.now();
  const seconds = (): number => (performance.now() - start) / 1000;
  try {
    let code = engine.ccall('engine_open', 'number', ['string', 'string', 'string'], [INP, RPT, OUT]);
    if (code === 0) {
      makeRoom(engine);
      for (let share = engine._engine_advance(EVERY); share < 1; share = engine._engine_advance(EVERY)) onProgress(share);
    }
    code = engine._engine_close();
    const took = seconds();
    if (code !== 0) return { ok: false, code, report: report(), output: null, seconds: took };
    onProgress(1);
    return { ok: true, code, report: report(), output: takeOutput(engine), seconds: took };
  } catch (error) {
    try {
      engine._engine_flush();
    } catch {
      // Then the report ends a little earlier.
    }
    return crash(wordsOf(error), report(), seconds());
  }
}
