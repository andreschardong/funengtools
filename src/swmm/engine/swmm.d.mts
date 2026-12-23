// The part of the compiled engine that core.ts uses. engine/shim.c has the functions themselves.
export interface Engine {
  FS: {
    writeFile(path: string, data: string | Uint8Array): void;
    readFile(path: string): Uint8Array<ArrayBuffer>;
    /** A file as Emscripten keeps it: `contents` may be longer than the file. */
    lookupPath(path: string): { node: { contents: Uint8Array<ArrayBuffer>; usedBytes: number } };
    mkdir(path: string): void;
    chdir(path: string): void;
  };
  ccall(name: 'engine_open', returns: 'number', takes: ['string', 'string', 'string'], values: [string, string, string]): number;
  _engine_output_size(): number;
  _engine_advance(milliseconds: number): number;
  _engine_close(): number;
  _engine_flush(): void;
}
export interface EngineOptions {
  print?: (line: string) => void;
  printErr?: (line: string) => void;
  /** The compiled engine. Without it, it is loaded from beside the script. */
  wasmBinary?: Uint8Array;
}
export default function createEngine(options?: EngineOptions): Promise<Engine>;
