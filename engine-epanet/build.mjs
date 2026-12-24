// Compiles EPANET to src/epanet/engine/epanet.mjs and epanet.wasm: `node engine-epanet/build.mjs`. Needs git, and Python
// except on Windows, where Emscripten brings its own. The first run downloads about 1.5 GB into engine-epanet/.build/,
// which git ignores.
//
//   --emsdk <folder>   an Emscripten SDK that is already installed, instead of downloading one
//   --epanet <folder>  a clone of EPANET that is already there
//   --out <folder>     where the two files go
//   -- <flags>         more flags for the compiler, to try things out
import { execFileSync } from 'node:child_process';
import {
  existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

const EMSCRIPTEN = '7.0.5';
const EMSDK_COMMIT = '8a318c8b9a41a21936328f0fdff3498d46b7b518';
const EPANET_TAG = 'refs/tags/2.2.0';
const EPANET_COMMIT = '6d7f5f9c08048ce6b25bb64340547446362ec389';

const here = import.meta.dirname;
const args = process.argv.slice(2);
const split = args.includes('--') ? args.indexOf('--') : args.length;
const extra = args.slice(split + 1);
const option = (name, otherwise) => {
  const at = args.slice(0, split).indexOf(name);
  return resolve(at < 0 ? otherwise : args[at + 1]);
};
const emsdk = option('--emsdk', join(here, '.build/emsdk'));
const epanet = option('--epanet', join(here, '.build/epanet'));
const out = option('--out', join(here, '../src/epanet/engine'));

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

fetchCommit(epanet, 'https://github.com/USEPA/EPANET2.2', EPANET_TAG, EPANET_COMMIT);
if (git(epanet, 'status', '--porcelain', 'SRC_engines')) throw new Error(`The source in ${epanet} was changed.`);
fetchCommit(emsdk, 'https://github.com/emscripten-core/emsdk', EMSDK_COMMIT, EMSDK_COMMIT);
if (!existsSync(join(emsdk, 'upstream/emscripten/emcc.py'))) {
  if (windows) run('cmd', ['/c', join(emsdk, 'emsdk.bat'), 'install', EMSCRIPTEN]);
  else run(join(emsdk, 'emsdk'), ['install', EMSCRIPTEN]);
}
// Writes its settings into its own folder only.
if (!existsSync(join(emsdk, '.emscripten'))) run(python(), [join(emsdk, 'emsdk.py'), 'activate', EMSCRIPTEN], { stdio: 'ignore' });

const solver = join(epanet, 'SRC_engines');
// main.c is EPA's command line; shim.c takes its place.
const sources = readdirSync(solver).filter((name) => name.endsWith('.c') && name !== 'main.c').sort();
mkdirSync(out, { recursive: true });
run(python(), [
  join(emsdk, 'upstream/emscripten/emcc.py'),
  ...sources,
  join(here, 'shim.c'),
  '-I.',
  '-o', join(out, 'epanet.mjs'),
  '-O3', '-w',
  // EPANET takes pi from the C library if it is there, and 3.141592654 if not. Microsoft's library hides it, so EPA's
  // program computes with 3.141592654. Asking for no more than POSIX hides it here too.
  '-D_POSIX_C_SOURCE=200809L',
  // EPA builds with Microsoft's compiler, which never relies on these two rules of C.
  '-fwrapv', '-fno-strict-aliasing',
  // A number too large for an int becomes the same int as in a Windows program.
  '-mno-nontrapping-fptoint',
  // EPANET can write past the end of an array, for one where a time has a fourth part (0:00:00:07). EPA's program stops
  // there, because Microsoft's compiler guards the stack. So does this one.
  '-fstack-protector-strong',
  // The engine opens every file through shim.c, and says there why it stopped.
  '-Wl,--wrap=fopen,--wrap=__stack_chk_fail',
  // And prints through it, which rounds a half as EPA's program does. Without the second line the compiler would call smaller
  // functions of the library in place of the first two, and shim.c would not see the numbers.
  '-Wl,--wrap=fprintf,--wrap=sprintf,--wrap=snprintf',
  '-fno-builtin-fprintf', '-fno-builtin-sprintf',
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

// On Windows, Emscripten ends two of the lines as Windows does. The repository has LF.
const loader = join(out, 'epanet.mjs');
writeFileSync(loader, readFileSync(loader, 'utf8').replaceAll('\r\n', '\n'));

for (const name of ['epanet.mjs', 'epanet.wasm']) console.log(`${name}: ${statSync(join(out, name)).size} bytes`);
