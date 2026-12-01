// `npm run light`: measures the garden's bounced light in a headless Chrome (or
// Edge) and writes public/assets/gi/probes.json. Run it again after moving or
// recolouring anything, or after changing the time-of-day light. Set CHROME if
// the browser is somewhere unusual. Takes a few minutes.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const browserPath = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((path) => path && existsSync(path));
if (!browserPath) throw new Error('No Chrome or Edge found; set CHROME to its path.');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const server = await createServer({ root, logLevel: 'error', server: { port: 5190, hmr: false, watch: null } });
await server.listen();
const profile = mkdtempSync(join(tmpdir(), 'garden-light-'));
const port = 9800 + Math.floor(Math.random() * 150);
const browser = spawn(browserPath, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--enable-gpu',
  '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--disable-gpu-watchdog', '--mute-audio',
  '--no-first-run', '--no-default-browser-check', '--window-size=640,360', 'about:blank',
], { stdio: 'ignore' });

try {
  let page;
  for (let i = 0; i < 80 && !page; i++) {
    await wait(250);
    try {
      page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
    } catch {}
  }
  if (!page) throw new Error('The browser did not start.');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  let failure = null; // the first graphics error: the measurement is wrong after one
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) pending.get(message.id)?.(message);
    else if (message.method === 'Runtime.consoleAPICalled') {
      const text = message.params.args.map((a) => a.value ?? a.description).join(' ');
      if (message.params.type === 'error') {
        if (!failure) console.log((failure = text).slice(0, 600));
      } else if (text.startsWith('light:')) console.log(text);
    }
  };
  const send = (method, params = {}) => new Promise((resolve) => {
    pending.set(++id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'Page error');
    return result.result.value;
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}?debug` });
  let ready = false;
  for (let i = 0; i < 480 && !ready; i++) {
    await wait(250);
    ready = await evaluate("typeof window.__garden?.bakeLight === 'function'");
  }
  if (!ready) throw new Error('The garden did not load.');

  const text = await evaluate('window.__garden.bakeLight()');
  if (failure) throw new Error('The graphics card reported errors, so nothing was saved.');
  mkdirSync(join(root, 'public/assets/gi'), { recursive: true });
  writeFileSync(join(root, 'public/assets/gi/probes.json'), text);
  console.log(`public/assets/gi/probes.json  ${(text.length / 1024).toFixed(0)} kB`);
  socket.close();
} finally {
  browser.kill();
  await server.close();
  await wait(500);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {} // the browser may still be letting go of it
}
process.exit(0);
