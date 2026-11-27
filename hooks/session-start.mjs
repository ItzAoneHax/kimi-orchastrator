import { claimPendingSession } from '../lib/config.mjs';
import { installInPage } from '../lib/inpage.mjs';
import { startService } from '../lib/cli-utils.mjs';
import { logLine } from '../lib/paths.mjs';

async function readStdin() {
  if (process.stdin.isTTY) return '';
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

let input = {};
try {
  const raw = (await readStdin()).trim();
  if (raw) input = JSON.parse(raw);
} catch {
  input = {};
}

try {
  const claimed = claimPendingSession(input.session_id);
  if (claimed) logLine('pending-session-claimed', input.session_id);
} catch (error) {
  logLine('pending-session-claim-error', error instanceof Error ? error.message : String(error));
}

try {
  const result = startService();
  if (!result.ok) logLine('session-start-service-error', result.error ?? 'unknown');
} catch (error) {
  logLine('session-start-service-error', error instanceof Error ? error.message : String(error));
}

try {
  const result = installInPage({ quiet: true, refresh: true });
  if (!result.ok) logLine('session-start-inpage-error', result.error ?? 'unknown');
} catch (error) {
  logLine('session-start-inpage-error', error instanceof Error ? error.message : String(error));
}
