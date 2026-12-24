// One run of EPANET 2.2, from the text of a model to its report and results. It holds the thread until it is done, so the
// page runs it in a worker.
import createEngine from './epanet.mjs';
import type { Engine, EngineOptions } from './epanet.mjs';
import { crash, wordsOf } from './result';
import type { RunResult } from './result';

export type Files = ReadonlyMap<string, Uint8Array>;
export interface CoreOptions {
  files?: Files | undefined;
  /** The file name of the model. EPANET writes it into the report and the .out file. */
  name?: string | undefined;
  onProgress?: (share: number) => void;
  engine?: EngineOptions;
}

/** Names that no file of a model has. */
const [RPT, OUT] = ['.rpt', '.out'];
/** EPANET's codes from here on are errors, and below it warnings. */
const FIRST_ERROR = 100;
const baseName = (path: string): string => path.replace(/^.*[\\/:]/s, '');
const silent = (): void => {};

const tooLarge = (bytes: number): Error => new Error(`its results take ${Math.ceil(bytes / 1e6)} MB, and this browser has no room for them. A longer report time step makes them smaller.`);

function roomFor(size: number): Uint8Array<ArrayBuffer> {
  try {
    return new Uint8Array(size);
  } catch {
    throw tooLarge(size);
  }
}
function takeOutput(engine: Engine): ArrayBuffer {
  const { contents, usedBytes } = engine.FS.lookupPath(OUT).node;
  try {
    return contents.length === usedBytes ? contents.buffer : contents.buffer.slice(0, usedBytes);
  } catch {
    throw tooLarge(usedBytes);
  }
}

/** EPANET keeps the project in a global variable, so every run gets an engine of its own. */
export async function runCore(inp: string, {
  files = new Map(), name = '', onProgress = silent, engine: options = {},
}: CoreOptions = {}): Promise<RunResult> {
  // Room for the whole .out file from the start: no copies while it grows, and results that cannot fit stop the run now and
  // not after the hydraulics.
  let room: Uint8Array<ArrayBuffer> | null = null;
  let placed = false;
  const onStep = (share: number, size: number, writing: boolean): void => {
    if (!placed) room ??= roomFor(size);
    if (writing && room) {
      const { node } = engine.FS.lookupPath(OUT);
      room.set(node.contents.subarray(0, node.usedBytes));
      node.contents = room;
      room = null;
      placed = true;
    }
    onProgress(share);
  };
  const engine = await createEngine({ print: silent, printErr: silent, onStep, ...options });
  const { FS } = engine;
  const report = (): string => {
    try {
      return new TextDecoder().decode(FS.readFile(RPT));
    } catch {
      return '';
    }
  };
  const model = baseName(name) || 'model.inp';
  FS.mkdir('/model');
  FS.chdir('/model');
  for (const [file, bytes] of files) FS.writeFile(baseName(file), bytes);
  FS.writeFile(model, inp);

  const start = performance.now();
  const seconds = (): number => (performance.now() - start) / 1000;
  try {
    const code = engine.ccall('engine_run', 'number', ['string', 'string', 'string'], [model, RPT, OUT]);
    const took = seconds();
    if (code > FIRST_ERROR) return { ok: false, code, report: report(), output: null, seconds: took };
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
