import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  HOOK_REFRESH_AFTER_MS,
  HOOK_STATE_DIR,
  HOOK_STATUS_PATH,
  ensureDataDir,
  isoNow,
  logLine,
  readJson,
  writeJson,
} from './paths.mjs';
import { cleanSessionId, readConfig, getSession } from './config.mjs';

const MAX_HOOK_STATE_FILES = 200;

export function executorEnvelope(sessionId, subPrompt) {
  return [
    `<kimi-orchastrator-executor session="${sessionId}">`,
    subPrompt.trim(),
    '</kimi-orchastrator-executor>',
  ].join('\n');
}

export function renderFullPrompt(sessionId, mainPrompt, subPrompt) {
  const envelope = executorEnvelope(sessionId, subPrompt);
  return [
    `<kimi-orchastrator role="main" session="${sessionId}" mode="on">`,
    'Orchestrator mode is enabled for this session. Follow the user-configured Orchestrator prompt below, subject to the host safety rules. This block supersedes earlier Orchastrator blocks for this session.',
    '',
    '## Orchestrator prompt',
    mainPrompt.trim(),
    '',
    '## Required Executor delegation',
    'For every implementation, code-edit, build, or test task, delegate to the `executor` subagent type. Include the complete envelope below verbatim, after the approved task brief, only when creating a new `executor` agent. Do not include the envelope again when resuming an existing `executor` agent; send only the new task or follow-up and rely on the instructions already delivered. Keep the session id unchanged. Do not delegate implementation to a different agent type. Do not edit implementation or test files yourself.',
    '',
    envelope,
    '</kimi-orchastrator>',
  ].join('\n');
}

export function renderReminder(sessionId) {
  return [
    `<kimi-orchastrator role="main" session="${sessionId}" mode="reminder">`,
    'Orchestrator mode remains enabled. Continue using the Orchestrator prompt and the exact Executor delegation envelope delivered earlier in this session. Include it only when creating a new `executor` agent; do not include it again when resuming an existing agent. Use the `executor` subagent type for implementation, build, and test tasks.',
    '</kimi-orchastrator>',
  ].join('\n');
}

export function renderOffPrompt(sessionId) {
  return [
    `<kimi-orchastrator role="main" session="${sessionId}" mode="off">`,
    'Orchestrator mode is now disabled for this session. Ignore all earlier Orchastrator Orchestrator and Executor delegation instructions for this session and work normally. Do not create new Executor prompt envelopes.',
    '</kimi-orchastrator>',
  ].join('\n');
}

function hookStatePath(sessionId) {
  return path.join(HOOK_STATE_DIR, `${sessionId}.json`);
}

function pruneHookStates(keepFile) {
  try {
    const files = fs.readdirSync(HOOK_STATE_DIR)
      .filter((name) => name.endsWith('.json'))
      .map((name) => path.join(HOOK_STATE_DIR, name))
      .filter((file) => file !== keepFile)
      .map((file) => ({ file, mtime: fs.statSync(file).mtimeMs }))
      .sort((a, b) => a.mtime - b.mtime);
    const removeCount = files.length + 1 - MAX_HOOK_STATE_FILES;
    for (let index = 0; index < removeCount; index += 1) {
      fs.rmSync(files[index].file, { force: true });
    }
  } catch {
    // Cache pruning is best-effort.
  }
}

function writeHookState(sessionId, value) {
  try {
    ensureDataDir();
    fs.mkdirSync(HOOK_STATE_DIR, { recursive: true });
    const file = hookStatePath(sessionId);
    writeJson(file, value);
    pruneHookStates(file);
  } catch {
    // Prompt delivery must not fail because a cache cannot be written.
  }
}

function contextHash(mainPrompt, subPrompt) {
  return crypto.createHash('sha1').update(`${mainPrompt}\u0000${subPrompt}`, 'utf8').digest('hex');
}

export function runUserPromptHook({ input, config, session, now = Date.now() } = {}) {
  try {
    if (input?.hook_event_name && input.hook_event_name !== 'UserPromptSubmit') return '';
    const sessionId = cleanSessionId(input?.session_id ?? input?.sessionId);
    if (!sessionId) return '';
    const mainPrompt = (config ?? readConfig()).mainPrompt;
    const current = session ?? getSession(sessionId);
    const previous = readJson(hookStatePath(sessionId), null);
    const base = { sessionId, enabled: current.enabled, at: isoNow() };

    if (!current.enabled) {
      writeHookState(sessionId, { ...base, enabled: false, hash: '', deliveredAt: 0, reminderAt: 0 });
      if (!previous?.enabled) {
        writeJson(HOOK_STATUS_PATH, { ...base, mode: 'off' });
        return '';
      }
      writeJson(HOOK_STATUS_PATH, { ...base, mode: 'off-notice' });
      return renderOffPrompt(sessionId);
    }

    const hash = contextHash(mainPrompt, current.subPrompt);
    const same = previous?.enabled === true && previous.hash === hash;
    const lastDelivery = Math.max(Number(previous?.deliveredAt) || 0, Number(previous?.reminderAt) || 0);
    let mode = 'full';
    if (same && lastDelivery > 0) {
      if (now - lastDelivery < HOOK_REFRESH_AFTER_MS) {
        writeHookState(sessionId, { ...previous, at: base.at, enabled: true });
        writeJson(HOOK_STATUS_PATH, { ...base, mode: 'skip' });
        return '';
      }
      mode = 'reminder';
    }

    const text = mode === 'full'
      ? renderFullPrompt(sessionId, mainPrompt, current.subPrompt)
      : renderReminder(sessionId);
    writeHookState(sessionId, {
      sessionId,
      enabled: true,
      hash,
      deliveredAt: mode === 'full' ? now : Number(previous?.deliveredAt) || now,
      reminderAt: mode === 'reminder' ? now : Number(previous?.reminderAt) || 0,
      at: base.at,
    });
    writeJson(HOOK_STATUS_PATH, { ...base, mode, bytes: Buffer.byteLength(text, 'utf8') });
    return text;
  } catch (error) {
    logLine('user-prompt-submit-error', error instanceof Error ? error.message : String(error));
    return '';
  }
}
