import path from 'node:path';
import { spawn } from 'node:child_process';
import { DATA_DIR, PLUGIN_ROOT, SERVICE_PATH, ensureDataDir, isAlive, readJson } from './paths.mjs';

export function serviceRunning() {
  const data = readJson(SERVICE_PATH, null);
  return Boolean(data && Number(data.pid) > 0 && isAlive(data.pid));
}

export function startService() {
  if (serviceRunning()) return { ok: true, already: true };
  try {
    ensureDataDir();
    const child = spawn(process.execPath, [path.join(PLUGIN_ROOT, 'lib', 'service.mjs')], {
      cwd: DATA_DIR,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env },
    });
    child.unref();
    return { ok: true, pid: child.pid };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
