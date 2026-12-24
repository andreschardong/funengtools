// Compiles EPA SWMM to src/swmm/engine/swmm.mjs and swmm.wasm: `node engine/build.mjs`. Needs git, and Python except on
// Windows, where Emscripten brings its own. The first run downloads about 1.5 GB into engine/.build/, which git ignores.
//
//   --emsdk <folder>   an Emscripten SDK that is already installed, instead of downloading one
//   --swmm <folder>    a clone of SWMM that is already there
//   --out <folder>     where the two files go
//   -- <flags>         more flags for the compiler, to try things out
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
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

// EPA builds its Windows program with fast floating point, and Microsoft's compiler then computes 550 of SWMM's divisions
// as multiplications: by 1/x where x divides more than once, by 1/1000 for 1000. A product can differ from the quotient in
// its last digit, and SWMM's results follow that digit. epa-arithmetic.json lists every such place, read from the
// compiler's own listing (engine/arithmetic). Written into a copy of the source, they make this compiler, which computes
// what the source says, round as EPA's program does.
function sourceAsEpaComputesIt(original, folder) {
  rmSync(folder, { recursive: true, force: true });
  cpSync(original, folder, { recursive: true });
  const { files } = JSON.parse(readFileSync(join(here, 'epa-arithmetic.json'), 'utf8'));
  const hash = (text) => createHash('sha256').update(text, 'latin1').digest('hex');
  for (const [name, { before, after, edits }] of Object.entries(files)) {
    // Git on Windows may have written the lines with CR LF. The places are counted without the CR.
    let text = readFileSync(join(folder, name), 'latin1').replaceAll('\r\n', '\n');
    if (hash(text) !== before) throw new Error(`${name} is not the file that epa-arithmetic.json was made from.`);
    for (const [at, cut, put] of edits) text = text.slice(0, at) + put + text.slice(at + cut);
    if (hash(text) !== after) throw new Error(`${name} did not come out as epa-arithmetic.json says.`);
    writeFileSync(join(folder, name), text, 'latin1');
  }
  return folder;
}

const solver = sourceAsEpaComputesIt(join(swmm, 'src/solver'), join(here, '.build/solver'));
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
