import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DATA_DIR,
  KIMI_CODE_HOME,
  HOOK_STATUS_PATH,
  SERVICE_PATH,
  STATE_PATH,
  VERSION,
  ensureDataDir,
  isAlive,
  isoNow,
  logLine,
  readJson,
  writeJson,
} from './paths.mjs';
import {
  DEFAULT_EXECUTOR,
  DEFAULT_ORCHESTRATOR,
  cleanSessionId,
  getSession,
  readConfig,
  readPending,
  readSessions,
  writeMainPrompt,
  writePending,
  writeSession,
} from './config.mjs';
import { findKimiCodeApp, installInPage, writeStateToApp } from './inpage.mjs';

const startedAt = isoNow();
const previous = readJson(STATE_PATH, null);
let revision = Number(previous?.revision) || 0;
let configRevision = Number(previous?.configRevision) || 0;
let sessionRevision = Number(previous?.sessionRevision) || 0;
let config = readConfig();
let sessions = readSessions();
let selectedSessionId = cleanSessionId(previous?.selectedSessionId);
let results = {};
let heartbeatAt = isoNow();
let stopping = false;
let stateDirty = true;
let lastStateWrite = 0;
let lastInpageCheck = 0;
let lastAppCheck = 0;
let appCache = null;
let logFd = null;
let logPath = '';
let logOffset = null;
let logTail = '';
let configJson = JSON.stringify(config);
let sessionsJson = JSON.stringify(sessions);
let commandQueue = [];
let draining = false;
const seenCommands = new Set();
const pendingChunks = new Map();

function selectedSession() {
  if (!selectedSessionId) return { id: '', ...readPending() };
  return { id: selectedSessionId, ...getSession(selectedSessionId) };
}

function currentState() {
  return {
    version: VERSION,
    revision,
    configRevision,
    sessionRevision,
    generatedAt: isoNow(),
    service: { ok: true, pid: process.pid, startedAt, heartbeatAt, version: VERSION },
    selectedSessionId,
    config,
    session: selectedSession(),
    results,
    delivery: { hook: readJson(HOOK_STATUS_PATH, null) },
    defaults: { mainPrompt: DEFAULT_ORCHESTRATOR, subPrompt: DEFAULT_EXECUTOR },
  };
}

function writeState({ force = false } = {}) {
  const now = Date.now();
  if (!force && now - lastStateWrite < 2_000) return;
  revision += 1;
  heartbeatAt = isoNow();
  const state = currentState();
  state.revision = revision;
  try {
    writeJson(STATE_PATH, state);
  } catch (error) {
    logLine('state-write-error', error instanceof Error ? error.message : String(error));
  }
  const app = appCache ?? findKimiCodeApp();
  if (app) writeStateToApp(app.webDir, state);
  lastStateWrite = now;
  stateDirty = false;
}

function syncDisk() {
  const nextConfig = readConfig();
  const nextConfigJson = JSON.stringify(nextConfig);
  if (nextConfigJson !== configJson) {
    config = nextConfig;
    configJson = nextConfigJson;
    configRevision += 1;
    stateDirty = true;
  }
  const nextSessions = readSessions();
  const nextSessionsJson = JSON.stringify(nextSessions);
  if (nextSessionsJson !== sessionsJson) {
    sessions = nextSessions;
    sessionsJson = nextSessionsJson;
    sessionRevision += 1;
    stateDirty = true;
  }
}

function rememberResult(id, result) {
  results = { ...results, [id]: result };
  const keys = Object.keys(results);
  if (keys.length > 60) {
    const next = { ...results };
    for (const key of keys.slice(0, keys.length - 60)) delete next[key];
    results = next;
  }
}

async function applyCommand(command) {
  switch (command.op) {
    case 'select-session':
      selectedSessionId = cleanSessionId(command.sessionId);
      stateDirty = true;
      return { session: selectedSession() };
    case 'save-main': {
      config = writeMainPrompt(command.mainPrompt);
      configJson = JSON.stringify(config);
      configRevision += 1;
      stateDirty = true;
      return { config, configRevision };
    }
    case 'save-session': {
      const id = cleanSessionId(command.sessionId);
      if (id) {
        selectedSessionId = id;
        const session = writeSession(id, {
          ...(typeof command.enabled === 'boolean' ? { enabled: command.enabled } : {}),
          ...(typeof command.subPrompt === 'string' ? { subPrompt: command.subPrompt } : {}),
        });
        sessions = readSessions();
        sessionsJson = JSON.stringify(sessions);
        sessionRevision += 1;
        stateDirty = true;
        return { session: { id, ...session }, sessionRevision };
      }
      selectedSessionId = '';
      const pending = writePending({
        ...(typeof command.enabled === 'boolean' ? { enabled: command.enabled } : {}),
        ...(typeof command.subPrompt === 'string' ? { subPrompt: command.subPrompt } : {}),
      });
      sessionRevision += 1;
      stateDirty = true;
      return { session: { id: '', ...pending }, sessionRevision };
    }
    case 'get-state':
      return { state: currentState() };
    default:
      throw new Error(`unknown operation: ${command.op}`);
  }
}

function acquireLock() {
  ensureDataDir();
  const existing = readJson(SERVICE_PATH, null);
  if (existing && Number(existing.pid) > 0 && Number(existing.pid) !== process.pid && isAlive(existing.pid)) return false;
  const lock = `${SERVICE_PATH}.lock`;
  try {
    const fd = fs.openSync(lock, 'wx');
    fs.writeSync(fd, String(process.pid));
    fs.closeSync(fd);
  } catch (error) {
    if (error?.code !== 'EEXIST') return false;
    let pid = 0;
    try {
      pid = Number(fs.readFileSync(lock, 'utf8').trim());
    } catch {
      pid = 0;
    }
    if (pid > 0 && pid !== process.pid && isAlive(pid)) return false;
    try {
      fs.rmSync(lock, { force: true });
      const fd = fs.openSync(lock, 'wx');
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
    } catch {
      return false;
    }
  }
  writeJson(SERVICE_PATH, { pid: process.pid, startedAt, heartbeatAt, version: VERSION });
  return true;
}

function releaseLock() {
  try {
    const current = readJson(SERVICE_PATH, null);
    if (current?.pid === process.pid) fs.rmSync(SERVICE_PATH, { force: true });
    fs.rmSync(`${SERVICE_PATH}.lock`, { force: true });
  } catch {
    // Shutdown remains best-effort.
  }
}

function findLogPath() {
  const candidates = [
    path.join(KIMI_CODE_HOME, 'logs', 'kimi-code-desktop.log'),
    path.join(os.homedir(), '.kimi-code', 'logs', 'kimi-code-desktop.log'),
    path.join(DATA_DIR, 'desktop.log'),
  ];
  return candidates.find((file) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  }) ?? null;
}

function syncLogPath() {
  const next = findLogPath();
  if (next !== logPath) {
    if (logFd !== null) {
      try { fs.closeSync(logFd); } catch { /* ignore */ }
    }
    logFd = null;
    logPath = next ?? '';
    logOffset = null;
    logTail = '';
  }
  if (logFd === null && logPath) {
    try {
      logFd = fs.openSync(logPath, 'r');
      logOffset = fs.statSync(logPath).size;
      logTail = '';
    } catch {
      logFd = null;
      logPath = '';
    }
  }
}

function decodeCommand(encoded) {
  try {
    return JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

function enqueueCommand(command) {
  if (!command || typeof command.op !== 'string') return;
  const id = typeof command.id === 'string' ? command.id.slice(0, 100) : '';
  if (!id || seenCommands.has(id)) return;
  seenCommands.add(id);
  if (seenCommands.size > 500) seenCommands.delete(seenCommands.values().next().value);
  commandQueue.push({ ...command, id });
}

function handleLine(line) {
  if (!line.includes('kimi-orchastrator:')) return;
  const chunk = line.match(/kimi-orchastrator:([A-Za-z0-9]+):(\d+):(\d+):([A-Za-z0-9+/=]+)/);
  if (!chunk) return;
  const [, id, rawIndex, rawTotal, text] = chunk;
  const index = Number(rawIndex);
  const total = Number(rawTotal);
  if (!Number.isInteger(index) || !Number.isInteger(total) || total <= 0 || total > 600 || index < 0 || index >= total) return;
  let entry = pendingChunks.get(id);
  if (!entry || entry.total !== total) {
    entry = { total, parts: new Array(total), received: 0, at: Date.now() };
    pendingChunks.set(id, entry);
  }
  if (entry.parts[index] === undefined) {
    entry.parts[index] = text;
    entry.received += 1;
    entry.at = Date.now();
  }
  if (entry.received === entry.total) {
    pendingChunks.delete(id);
    enqueueCommand(decodeCommand(entry.parts.join('')));
  }
  for (const [key, value] of pendingChunks) {
    if (Date.now() - value.at > 60_000) pendingChunks.delete(key);
  }
}

function pumpLog() {
  syncLogPath();
  if (logFd === null || !logPath) return;
  let stat;
  try { stat = fs.statSync(logPath); } catch {
    logPath = '';
    logFd = null;
    return;
  }
  if (stat.size < logOffset) {
    logOffset = 0;
    logTail = '';
  }
  if (stat.size === logOffset) return;
  const length = Math.min(stat.size - logOffset, 1_000_000);
  const buffer = Buffer.alloc(length);
  let read = 0;
  try { read = fs.readSync(logFd, buffer, 0, length, logOffset); } catch { return; }
  logOffset += read;
  logTail += buffer.toString('utf8', 0, read);
  const lines = logTail.split(/\r?\n/);
  logTail = lines.pop() || '';
  for (const line of lines) handleLine(line);
}

async function drainCommands() {
  if (draining) return;
  draining = true;
  try {
    while (commandQueue.length && !stopping) {
      const command = commandQueue.shift();
      const at = isoNow();
      try {
        const value = await applyCommand(command);
        rememberResult(command.id, { id: command.id, op: command.op, ok: true, at, ...value });
        stateDirty = true;
        writeState({ force: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        rememberResult(command.id, { id: command.id, op: command.op, ok: false, error: message, at });
        stateDirty = true;
        writeState({ force: true });
        logLine('command-error', command.op, command.id, message);
      }
    }
  } finally {
    draining = false;
  }
}

function ensureInPage() {
  const now = Date.now();
  if (now - lastInpageCheck < 5_000) return;
  lastInpageCheck = now;
  if (now - lastAppCheck > 30_000) {
    appCache = findKimiCodeApp({ refresh: true });
    lastAppCheck = now;
  }
  if (!appCache) return;
  try {
    const result = installInPage({ quiet: true, state: currentState() });
    if (result.ok && result.changed) stateDirty = true;
  } catch (error) {
    logLine('inpage-tick-error', error instanceof Error ? error.message : String(error));
  }
}

async function tick() {
  if (stopping) return;
  try {
    pumpLog();
    await drainCommands();
    syncDisk();
    ensureInPage();
    writeState();
    writeJson(SERVICE_PATH, { pid: process.pid, startedAt, heartbeatAt: isoNow(), version: VERSION });
  } catch (error) {
    logLine('tick-error', error instanceof Error ? error.message : String(error));
  }
}

function shutdown() {
  if (stopping) return;
  stopping = true;
  if (logFd !== null) {
    try { fs.closeSync(logFd); } catch { /* ignore */ }
  }
  releaseLock();
  process.exit(0);
}

async function main() {
  if (!acquireLock()) process.exit(0);
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('uncaughtException', (error) => logLine('service-error', error?.stack ?? String(error)));
  process.on('unhandledRejection', (error) => logLine('service-rejection', error?.stack ?? String(error)));
  appCache = findKimiCodeApp({ refresh: true });
  writeState({ force: true });
  ensureInPage();
  setInterval(() => { tick().catch(() => {}); }, 1_000);
  await tick();
}

main().catch((error) => {
  logLine('service-fatal', error?.stack ?? String(error));
  releaseLock();
  process.exit(1);
});
