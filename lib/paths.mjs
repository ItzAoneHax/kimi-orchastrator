import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WEB_DIR = path.join(PLUGIN_ROOT, 'web');
export const KIMI_CODE_HOME = process.env.KIMI_CODE_HOME?.trim() || path.join(os.homedir(), '.kimi-code');
export const DATA_DIR = process.env.KIMI_ORCHASTRATOR_HOME?.trim() || path.join(KIMI_CODE_HOME, 'orchastrator');
export const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
export const SESSIONS_PATH = path.join(DATA_DIR, 'sessions.json');
export const PENDING_PATH = path.join(DATA_DIR, 'pending-session.json');
export const STATE_PATH = path.join(DATA_DIR, 'state.json');
export const SERVICE_PATH = path.join(DATA_DIR, 'service.json');
export const LOG_PATH = path.join(DATA_DIR, 'kimi-orchastrator.log');
export const HOOK_STATE_DIR = path.join(DATA_DIR, 'hook-state');
export const HOOK_STATUS_PATH = path.join(DATA_DIR, 'hook-status.json');
export const INPAGE_ASSET_DIR = 'kimi-orchastrator';
export const BUNDLE_NAME = 'kimi-orchastrator.js';
export const STATE_NAME = 'state.json';
export const VERSION = '1.0.0';
export const HOOK_REFRESH_AFTER_MS = 10 * 60 * 1000;
export const MAX_PROMPT_CHARS = 100_000;
export const MAX_SESSIONS = 100;

export function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  return DATA_DIR;
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  ensureDataDir();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

export function writeTextAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}

export function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

export function isAlive(pid) {
  const value = Number(pid);
  if (!Number.isFinite(value) || value <= 0) return false;
  try {
    process.kill(value, 0);
    return true;
  } catch {
    return false;
  }
}

export function isoNow() {
  return new Date().toISOString();
}

export function hashText(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 10);
}

export function logLine(...parts) {
  try {
    ensureDataDir();
    if (fs.existsSync(LOG_PATH) && fs.statSync(LOG_PATH).size > 2 * 1024 * 1024) {
      fs.renameSync(LOG_PATH, `${LOG_PATH}.1`);
    }
    fs.appendFileSync(LOG_PATH, `${isoNow()} ${parts.join(' ')}\n`);
  } catch {
    // Hooks and the service stay fail-open when logging is unavailable.
  }
}
