// Compiles EPA SWMM to src/swmm/engine/swmm.mjs and swmm.wasm: `node engine/build.mjs`. Needs git, and Python except on
// Windows, where Emscripten brings its own. The first run downloads about 1.5 GB into engine/.build/, which git ignores.
//
//   --emsdk <folder>   an Emscripten SDK that is already installed, instead of downloading one
//   --swmm <folder>    a clone of SWMM that is already there
//   --out <folder>     where the two files go
//   -- <flags>         more flags for the compiler, to try things out
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const EMSCRIPTEN = '7.0.5';
const EMSDK_COMMIT = '8a318c8b9a41a21936328f0fdff3498d46b7b518';
const SWMM_TAG = 'v5.2.4';
const SWMM_COMMIT = '7952ca837988b1c32f791812eccc9fd64547e093';

const here = import.meta.dirname;
const args = process.argv.slice(2);
const split = args.includes('--') ? args.indexOf('--') : args.length;
const extra = args.slice(split + 1);
const option = (name, otherwise) => {
  const at = args.slice(0, split).indexOf(name);
  return resolve(at < 0 ? otherwise : args[at + 1]);
};
const emsdk = option('--emsdk', join(here, '.build/emsdk'));
const swmm = option('--swmm', join(here, '.build/swmm'));
const out = option('--out', join(here, '../src/swmm/engine'));

const windows = process.platform === 'win32';
const run = (program, parameters, settings = {}) => execFileSync(program, parameters, { stdio: 'inherit', ...settings });
const git = (folder, ...parameters) => execFileSync('git', ['-C', folder, ...parameters], { encoding: 'utf8' }).trim();
const python = () => {
  if (!windows) return 'python3';
  const [version] = readdirSync(join(emsdk, 'python'));
  return join(emsdk, 'python', version, 'python.exe');
};

function fetchCommit(folder, address, reference, commit) {
  if (!existsSync(folder)) {
    mkdirSync(folder, { recursive: true });
    git(folder, 'init', '--quiet');
    git(folder, 'fetch', '--quiet', '--depth', '1', address, reference);
    git(folder, 'checkout', '--quiet', 'FETCH_HEAD');
  }
  const found = git(folder, 'rev-parse', 'HEAD');
  if (found !== commit) throw new Error(`${folder} is at ${found}, not at ${commit}.`);
}

fetchCommit(swmm, 'https://github.com/USEPA/Stormwater-Management-Model', SWMM_TAG, SWMM_COMMIT);
if (git(swmm, 'status', '--porcelain', 'src/solver')) throw new Error(`The source in ${swmm} was changed.`);
fetchCommit(emsdk, 'https://github.com/emscripten-core/emsdk', EMSDK_COMMIT, EMSDK_COMMIT);
if (!existsSync(join(emsdk, 'upstream/emscripten/emcc.py'))) {
  if (windows) run('cmd', ['/c', join(emsdk, 'emsdk.bat'), 'install', EMSCRIPTEN]);
  else run(join(emsdk, 'emsdk'), ['install', EMSCRIPTEN]);
}
// Writes its settings into its own folder only.
if (!existsSync(join(emsdk, '.emscripten'))) run(python(), [join(emsdk, 'emsdk.py'), 'activate', EMSCRIPTEN], { stdio: 'ignore' });

const solver = join(swmm, 'src/solver');
const sources = readdirSync(solver).filter((name) => name.endsWith('.c')).sort();
mkdirSync(out, { recursive: true });
run(python(), [
  join(emsdk, 'upstream/emscripten/emcc.py'),
  ...sources,
  join(here, 'shim.c'),
  '-I.', '-Iinclude',
  '-o', join(out, 'swmm.mjs'),
  '-O3', '-w',
  // EPA builds with Microsoft's compiler, which never relies on these two rules of C.
  '-fwrapv', '-fno-strict-aliasing',
  // A number too large for an int becomes the same int as in a Windows program. SWMM's warning 09 depends on it.
  '-mno-nontrapping-fptoint',
  // The engine opens every file through shim.c.
  '-Wl,--wrap=fopen,--wrap=realpath',
  // As much stack as a Windows program has. Emscripten's own 64 KB would overflow without a word.
  '-sSTACK_SIZE=1MB',
  '-sALLOW_MEMORY_GROWTH',
  '-sENVIRONMENT=worker',
  '-sDYNAMIC_EXECUTION=0',
  '-sSUPPORT_LONGJMP=0',
  '-sINCOMING_MODULE_JS_API=print,printErr,wasmBinary',
  '-sEXPORTED_RUNTIME_METHODS=FS,ccall',
  ...extra,
], { cwd: solver, env: { ...process.env, EM_CONFIG: join(emsdk, '.emscripten'), EMCC_SKIP_SANITY_CHECK: '1' } });

for (const name of ['swmm.mjs', 'swmm.wasm']) console.log(`${name}: ${statSync(join(out, name)).size} bytes`);
