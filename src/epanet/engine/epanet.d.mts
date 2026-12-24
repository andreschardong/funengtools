// The part of the compiled engine that core.ts uses. engine-epanet/shim.c has the functions themselves.
export interface Engine {
  FS: {
    writeFile(path: string, data: string | Uint8Array): void;
    readFile(path: string): Uint8Array<ArrayBuffer>;
    /** A file as Emscripten keeps it: `contents` may be longer than the file. */
    lookupPath(path: string): { node: { contents: Uint8Array<ArrayBuffer>; usedBytes: number } };
    mkdir(path: string): void;
    chdir(path: string): void;
  };
  ccall(name: 'engine_run', returns: 'number', takes: ['string', 'string', 'string'], values: [string, string, string]): number;
  _engine_flush(): void;
}
export interface EngineOptions {
  print?: (line: string) => void;
  printErr?: (line: string) => void;
  /** The compiled engine. Without it, it is loaded from beside the script. */
  wasmBinary?: Uint8Array;
  /** Hears from the engine during a run: the share that is done, how large the .out file will be, and whether it is begun. */
  onStep?: (share: number, size: number, writing: boolean) => void;
}
export default function createEngine(options?: EngineOptions): Promise<Engine>;
