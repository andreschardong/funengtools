// What a run gives back, on both sides of the worker.
export interface RunResult {
  /** EPANET finished without an error. It may have warned: then `code` is not 0. */
  ok: boolean;
  /** EPANET's own number: 0 for none, 1 to 6 for its last kind of warning, above 100 for an error. Or CRASHED. */
  code: number;
  /** EPANET's .rpt file. */
  report: string;
  /** EPANET's binary .out file, when the run finished. Names in it are UTF-8. */
  output: ArrayBuffer | null;
  /** How long the engine took, without loading it. */
  seconds: number;
}

/** The engine itself failed, and not EPANET's check of the model. */
export const CRASHED = -1;
export const crash = (why: string, report = '', seconds = 0): RunResult => ({
  ok: false,
  code: CRASHED,
  report: `${report && `${report.trimEnd()}\n\n`}  The EPANET engine stopped${why && `: ${why}`}\n`,
  output: null,
  seconds,
});
/** Emscripten adds advice for programmers to its messages. */
export const wordsOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/ Build with -sASSERTIONS.*/s, '');
