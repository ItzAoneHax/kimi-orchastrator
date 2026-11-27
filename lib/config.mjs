import fs from 'node:fs';
import { DEFAULT_EXECUTOR, DEFAULT_ORCHESTRATOR } from './defaults.mjs';
import {
  CONFIG_PATH,
  MAX_PROMPT_CHARS,
  MAX_SESSIONS,
  PENDING_PATH,
  SESSIONS_PATH,
  isoNow,
  readJson,
  writeJson,
} from './paths.mjs';

export { DEFAULT_EXECUTOR, DEFAULT_ORCHESTRATOR };

const SESSION_ID_RE = /^[A-Za-z0-9._-]{1,180}$/;

export function cleanSessionId(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  return SESSION_ID_RE.test(id) ? id : '';
}

function cleanPrompt(value, fallback) {
  return typeof value === 'string' ? value.slice(0, MAX_PROMPT_CHARS) : fallback;
}

export function defaultSession() {
  return { enabled: false, subPrompt: DEFAULT_EXECUTOR, updatedAt: null };
}

export function normalizeConfig(input) {
  return {
    version: 1,
    mainPrompt: cleanPrompt(input?.mainPrompt, DEFAULT_ORCHESTRATOR),
  };
}

export function normalizeSession(input) {
  return {
    enabled: input?.enabled === true,
    subPrompt: cleanPrompt(input?.subPrompt, DEFAULT_EXECUTOR),
    updatedAt: typeof input?.updatedAt === 'string' ? input.updatedAt : null,
  };
}

export function normalizeSessions(input) {
  const source = input?.sessions && typeof input.sessions === 'object' ? input.sessions : {};
  const entries = Object.entries(source)
    .filter(([id]) => cleanSessionId(id) === id)
    .map(([id, value]) => [id, normalizeSession(value)])
    .sort((a, b) => Date.parse(b[1].updatedAt || '') - Date.parse(a[1].updatedAt || ''))
    .slice(0, MAX_SESSIONS);
  return { version: 1, sessions: Object.fromEntries(entries) };
}

export function readConfig() {
  return normalizeConfig(readJson(CONFIG_PATH, null));
}

export function writeMainPrompt(mainPrompt) {
  if (typeof mainPrompt !== 'string') throw new Error('mainPrompt must be a string');
  if (mainPrompt.length > MAX_PROMPT_CHARS) throw new Error(`mainPrompt exceeds ${MAX_PROMPT_CHARS} characters`);
  const config = normalizeConfig({ mainPrompt });
  writeJson(CONFIG_PATH, config);
  return config;
}

export function readSessions() {
  return normalizeSessions(readJson(SESSIONS_PATH, null));
}

export function getSession(sessionId) {
  const id = cleanSessionId(sessionId);
  if (!id) return defaultSession();
  return readSessions().sessions[id] ?? defaultSession();
}

export function writeSession(sessionId, patch) {
  const id = cleanSessionId(sessionId);
  if (!id) throw new Error('A valid sessionId is required');
  const data = readSessions();
  const previous = data.sessions[id] ?? defaultSession();
  if (patch?.enabled !== undefined && typeof patch.enabled !== 'boolean') {
    throw new Error('enabled must be a boolean');
  }
  if (patch?.subPrompt !== undefined && typeof patch.subPrompt !== 'string') {
    throw new Error('subPrompt must be a string');
  }
  if (typeof patch?.subPrompt === 'string' && patch.subPrompt.length > MAX_PROMPT_CHARS) {
    throw new Error(`subPrompt exceeds ${MAX_PROMPT_CHARS} characters`);
  }
  data.sessions[id] = normalizeSession({
    ...previous,
    ...(patch?.enabled !== undefined ? { enabled: patch.enabled } : {}),
    ...(patch?.subPrompt !== undefined ? { subPrompt: patch.subPrompt } : {}),
    updatedAt: isoNow(),
  });
  const normalized = normalizeSessions(data);
  writeJson(SESSIONS_PATH, normalized);
  return normalized.sessions[id] ?? defaultSession();
}

export function readPending() {
  const value = readJson(PENDING_PATH, null);
  if (!value || typeof value !== 'object') return defaultSession();
  return normalizeSession(value);
}

export function writePending(patch) {
  const previous = readPending();
  const next = normalizeSession({
    ...previous,
    ...(patch?.enabled !== undefined ? { enabled: patch.enabled === true } : {}),
    ...(typeof patch?.subPrompt === 'string' ? { subPrompt: patch.subPrompt } : {}),
    updatedAt: isoNow(),
  });
  writeJson(PENDING_PATH, next);
  return next;
}

export function claimPendingSession(sessionId) {
  const id = cleanSessionId(sessionId);
  if (!id) return null;
  const pending = readPending();
  const age = Date.now() - Date.parse(pending.updatedAt || '');
  if (!pending.updatedAt || !Number.isFinite(age) || age < 0 || age > 10 * 60 * 1000) return null;
  const session = writeSession(id, pending);
  try {
    fs.rmSync(PENDING_PATH, { force: true });
  } catch {
    // A later claim is harmless because the session already has an explicit state.
  }
  return session;
}
