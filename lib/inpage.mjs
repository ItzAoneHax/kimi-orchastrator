import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  BUNDLE_NAME,
  INPAGE_ASSET_DIR,
  STATE_NAME,
  STATE_PATH,
  VERSION,
  WEB_DIR,
  hashText,
  logLine,
  readJson,
  readText,
  writeTextAtomic,
} from './paths.mjs';

export const SUB_START = '<!-- kimi-orchastrator:inpage:start -->';
export const SUB_END = '<!-- kimi-orchastrator:inpage:end -->';
export const STANDALONE_START = '<!-- kimi-orchastrator:standalone:start -->';
export const STANDALONE_END = '<!-- kimi-orchastrator:standalone:end -->';
export const WALLPAPER_START = '<!-- kimi-wallpaper:inpage:start -->';
export const WALLPAPER_END = '<!-- kimi-wallpaper:inpage:end -->';

const BUNDLE_SOURCE = path.join(WEB_DIR, 'inpage', 'kimi-orchastrator.js');
let cachedApp = null;
let cachedAppAt = 0;

function runningAppPath() {
  if (process.platform !== 'win32') return null;
  try {
    const output = execFileSync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "(Get-Process -Name 'Kimi Code' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Path)",
    ], { encoding: 'utf8', windowsHide: true, timeout: 4_000 });
    return output.trim() || null;
  } catch {
    return null;
  }
}

function commonAppPaths() {
  const output = [];
  const local = process.env.LOCALAPPDATA;
  const programFiles = process.env.ProgramFiles;
  const programFiles86 = process.env['ProgramFiles(x86)'];
  if (process.platform === 'win32') {
    for (const base of [local && path.join(local, 'Programs'), programFiles, programFiles86]) {
      if (base) output.push(path.join(base, 'Kimi Code', 'Kimi Code.exe'));
    }
    for (const letter of 'CDEFGH') {
      output.push(`${letter}:\\Kimi Code\\Kimi Code.exe`);
      output.push(`${letter}:\\Program Files\\Kimi Code\\Kimi Code.exe`);
    }
  } else if (process.platform === 'darwin') {
    output.push('/Applications/Kimi Code.app/Contents/MacOS/Kimi Code');
    output.push(path.join(os.homedir(), 'Applications', 'Kimi Code.app', 'Contents', 'MacOS', 'Kimi Code'));
  } else if (process.platform === 'linux') {
    output.push('/opt/Kimi Code/kimi-code', '/usr/lib/kimi-code/kimi-code');
    output.push(path.join(os.homedir(), '.local', 'share', 'kimi-code', 'kimi-code'));
  }
  return output;
}

function webDirFor(exe) {
  const root = path.dirname(exe);
  const candidates = process.platform === 'darwin'
    ? [path.join(root, '..', 'Resources', 'desktop-dist'), path.join(root, 'desktop-dist')]
    : [path.join(root, 'resources', 'desktop-dist'), path.join(root, 'desktop-dist')];
  for (const dir of candidates) {
    try {
      if (fs.statSync(path.join(dir, 'index.html')).isFile()) return { root, webDir: dir };
    } catch {
      // Try the next installation layout.
    }
  }
  return null;
}

export function findKimiCodeApp({ refresh = false, maxAgeMs = 60_000 } = {}) {
  if (!refresh && cachedApp && Date.now() - cachedAppAt < maxAgeMs) return cachedApp;
  const candidates = [process.env.KIMI_CODE_APP, runningAppPath(), ...commonAppPaths()].filter(Boolean);
  const seen = new Set();
  for (const file of candidates) {
    if (seen.has(file)) continue;
    seen.add(file);
    const found = webDirFor(file);
    if (found) {
      cachedApp = { exe: file, ...found };
      cachedAppAt = Date.now();
      return cachedApp;
    }
  }
  return null;
}

export function assetsDirFor(webDir) {
  return path.join(webDir, 'assets', INPAGE_ASSET_DIR);
}

export function stateFileFor(webDir) {
  return path.join(assetsDirFor(webDir), STATE_NAME);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function blockPattern(start, end) {
  return new RegExp(`\\s*${escapeRegExp(start)}[\\s\\S]*?${escapeRegExp(end)}`, 'g');
}

function removeBlocks(html) {
  return html
    .replace(blockPattern(SUB_START, SUB_END), '')
    .replace(blockPattern(STANDALONE_START, STANDALONE_END), '');
}

function scriptTag(hash) {
  return `<script src="/assets/${INPAGE_ASSET_DIR}/${BUNDLE_NAME}?v=${hash}"></script>`;
}

function insertBeforeMainModule(html, block) {
  const moduleAt = html.search(/<script\s+type=["']module["']/i);
  if (moduleAt >= 0) return `${html.slice(0, moduleAt)}${block}\n${html.slice(moduleAt)}`;
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `${block}\n</head>`);
  return `${html}\n${block}`;
}

function patchIndex(webDir, hash) {
  const file = path.join(webDir, 'index.html');
  const original = readText(file);
  const wallpaperAt = original.indexOf(WALLPAPER_START);
  const wallpaperEnd = original.indexOf(WALLPAPER_END, wallpaperAt + WALLPAPER_START.length);
  const wantsNested = wallpaperAt >= 0 && wallpaperEnd > wallpaperAt;
  const subAt = original.indexOf(SUB_START);
  const standaloneAt = original.indexOf(STANDALONE_START);
  const current = original.includes(`${BUNDLE_NAME}?v=${hash}`);
  const nestedInside = subAt > wallpaperAt && subAt < wallpaperEnd;
  if (current && wantsNested && nestedInside && standaloneAt < 0) return false;
  if (current && !wantsNested && subAt < 0 && standaloneAt >= 0) return false;
  const backup = `${file}.kimi-orchastrator.bak`;
  try {
    if (!fs.existsSync(backup)) fs.copyFileSync(file, backup);
  } catch {
    // The marker is sufficient for clean removal even if a backup cannot be made.
  }

  let next = removeBlocks(original);
  const nextWallpaperAt = next.indexOf(WALLPAPER_START);
  const nextWallpaperEnd = next.indexOf(WALLPAPER_END, nextWallpaperAt + WALLPAPER_START.length);
  if (wantsNested && nextWallpaperAt >= 0 && nextWallpaperEnd > nextWallpaperAt) {
    const block = `\n${SUB_START}\n${scriptTag(hash)}\n${SUB_END}\n`;
    next = `${next.slice(0, nextWallpaperEnd)}${block}${next.slice(nextWallpaperEnd)}`;
  } else {
    next = insertBeforeMainModule(next, `${STANDALONE_START}\n${scriptTag(hash)}\n${STANDALONE_END}`);
  }
  if (next === original) return false;
  writeTextAtomic(file, next);
  return true;
}

function writeIfChanged(file, content) {
  try {
    if (readText(file) === content) return false;
  } catch {
    // Missing files are written below.
  }
  writeTextAtomic(file, content);
  return true;
}

function syncAssets(webDir, state) {
  const source = readText(BUNDLE_SOURCE);
  const hash = hashText(source);
  const assetsDir = assetsDirFor(webDir);
  fs.mkdirSync(assetsDir, { recursive: true });
  let changed = writeIfChanged(path.join(assetsDir, BUNDLE_NAME), source);
  writeIfChanged(path.join(assetsDir, STATE_NAME), `${JSON.stringify(state ?? {}, null, 2)}\n`);
  const installFile = path.join(assetsDir, 'install.json');
  const previous = readJson(installFile, null);
  const install = {
    version: VERSION,
    hash,
    webDir,
    installedAt: previous?.installedAt ?? new Date().toISOString(),
  };
  changed = writeIfChanged(installFile, `${JSON.stringify(install, null, 2)}\n`) || changed;
  return { assetsDir, hash, changed };
}

export function installInPage({ quiet = false, state = undefined, refresh = false } = {}) {
  const app = findKimiCodeApp({ refresh });
  if (!app) return { ok: false, error: 'Kimi Code installation not found' };
  try {
    fs.accessSync(app.webDir, fs.constants.W_OK);
  } catch {
    return { ok: false, error: `No write access: ${app.webDir}`, app: app.exe, webDir: app.webDir };
  }
  const appStateFile = stateFileFor(app.webDir);
  const currentState = state ?? readJson(appStateFile, readJson(STATE_PATH, {}));
  const synced = syncAssets(app.webDir, currentState);
  const patched = patchIndex(app.webDir, synced.hash);
  const changed = synced.changed || patched;
  if (!quiet && changed) logLine('inpage-install', app.webDir, synced.hash);
  return { ok: true, app: app.exe, webDir: app.webDir, assetsDir: synced.assetsDir, hash: synced.hash, changed };
}

export function writeStateToApp(webDir, state) {
  try {
    writeIfChanged(path.join(stateFileFor(webDir)), `${JSON.stringify(state, null, 2)}\n`);
    return true;
  } catch {
    return false;
  }
}

export function removeInPage() {
  const app = findKimiCodeApp({ refresh: true });
  if (!app) return { ok: false, error: 'Kimi Code installation not found' };
  const file = path.join(app.webDir, 'index.html');
  try {
    const original = readText(file);
    const next = removeBlocks(original);
    if (next !== original) writeTextAtomic(file, next);
    fs.rmSync(assetsDirFor(app.webDir), { recursive: true, force: true });
    fs.rmSync(`${file}.kimi-orchastrator.bak`, { force: true });
  } catch {
    // Removal is idempotent.
  }
  return { ok: true, app: app.exe, webDir: app.webDir };
}

export function inPageStatus() {
  const app = findKimiCodeApp({ refresh: true });
  if (!app) return { ok: false, installed: false, error: 'Kimi Code installation not found' };
  const source = readText(BUNDLE_SOURCE);
  const hash = hashText(source);
  let html = '';
  let bundle = '';
  try {
    html = readText(path.join(app.webDir, 'index.html'));
    bundle = readText(path.join(assetsDirFor(app.webDir), BUNDLE_NAME));
  } catch {
    // Status reports the missing marker or bundle below.
  }
  const marker = html.includes(SUB_START) || html.includes(STANDALONE_START);
  return {
    ok: true,
    app: app.exe,
    webDir: app.webDir,
    installed: marker,
    bundleCurrent: bundle === source,
    current: marker && bundle === source && html.includes(`${BUNDLE_NAME}?v=${hash}`),
    hash,
  };
}
