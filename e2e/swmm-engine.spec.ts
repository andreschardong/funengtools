// The SWMM engine in a real page: its worker, its files and the security policy. The page is one of its own, built here with
// Vite, so that this works without a tool of the site around it.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { build } from 'vite';
import { expect, test } from './helpers';

const FIXTURES = resolve(import.meta.dirname, '../src/swmm/engine/fixtures');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const policy = (scripts: string): string => `default-src 'none'; script-src 'self'${scripts}; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'`;

let folder: string;
let server: Server;
let address: string;

test.beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'swmm-engine-'));
  await build({
    root: FIXTURES,
    configFile: false,
    logLevel: 'error',
    build: { outDir: folder, target: 'es2023', assetsInlineLimit: 0, rollupOptions: { input: join(FIXTURES, 'page.html') } },
  });
  server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    try {
      const body = await readFile(join(folder, pathname));
      // A worker has the policy of its own script. So only the files in assets/ may compile WebAssembly, and no page.
      response.writeHead(200, { 'Content-Type': TYPES[extname(pathname)] ?? 'text/plain', 'Content-Security-Policy': policy(pathname.startsWith('/assets/') ? " 'wasm-unsafe-eval'" : '') });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/page.html`;
});
test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise((closed) => server.close(closed));
  await rm(folder, { recursive: true, force: true });
});

test('runs a model in a worker, and stops when told to', { tag: '@engines' }, async ({ page }) => {
  const loaded: string[] = [];
  page.on('request', (request) => loaded.push(new URL(request.url()).pathname));
  await page.goto(address);
  await page.waitForFunction(() => 'runModel' in window);
  // Nothing of the engine is loaded before the first run.
  expect(loaded.filter((path) => /worker|\.wasm/.test(path))).toEqual([]);

  const inp = await readFile(join(FIXTURES, 'ditch.inp'), 'utf8');
  const rain = await readFile(join(FIXTURES, 'field.dat'), 'utf8');
  const result = await page.evaluate(async ([model, data]) => {
    const shares: number[] = [];
    const files = new Map([['field.dat', new TextEncoder().encode(data)]]);
    const { output, ...rest } = await window.runModel(model, { files, onProgress: (share) => shares.push(share) });
    return { ...rest, bytes: output?.byteLength, last: shares.at(-1) };
  }, [inp, rain] as const);
  expect(result).toMatchObject({ ok: true, code: 0, last: 1, bytes: (await readFile(join(FIXTURES, 'ditch.out'))).length });
  expect(result.report.split('  Analysis begun on')[0]).toBe(await readFile(join(FIXTURES, 'ditch.rpt'), 'utf8'));

  // A century of the same field would take a while.
  const stopped = await page.evaluate(async ([model, data]) => {
    const control = new AbortController();
    const files = new Map([['field.dat', new TextEncoder().encode(data)]]);
    return window.runModel(model, { files, signal: control.signal, onProgress: () => control.abort() }).then(() => 'finished', (error: Error) => error.name);
  }, [inp.replace(/(END_DATE +)\S+/, '$106/02/2123'), rain] as const);
  expect(stopped).toBe('AbortError');
});
