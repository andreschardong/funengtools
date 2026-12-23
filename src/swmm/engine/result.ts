// What a run gives back, on both sides of the worker.
export interface RunResult {
  /** SWMM finished without an error. Its warnings are in the report. */
  ok: boolean;
  /** SWMM's own error number, 0 for none, or CRASHED. */
  code: number;
  /** SWMM's .rpt file. */
  report: string;
  /** SWMM's binary .out file, when the run finished. Names in it are UTF-8. */
  output: ArrayBuffer | null;
  /** How long the engine took, without loading it. */
  seconds: number;
}

/** The engine itself failed, and not SWMM's check of the model. */
export const CRASHED = -1;
export const crash = (why: string, report = '', seconds = 0): RunResult => ({
  ok: false,
  code: CRASHED,
  report: `${report && `${report.trimEnd()}\n\n`}  The SWMM engine stopped${why && `: ${why}`}\n`,
  output: null,
  seconds,
});
/** Emscripten adds advice for programmers to its messages. */
export const wordsOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/ Build with -sASSERTIONS.*/s, '');
