import { installInPage, inPageStatus, removeInPage } from './inpage.mjs';
import { serviceRunning, startService } from './cli-utils.mjs';
import { STATE_PATH, readJson } from './paths.mjs';

const command = String(process.argv[2] || 'status').toLowerCase();
let result;
switch (command) {
  case 'install':
    result = installInPage({ refresh: true });
    break;
  case 'remove':
    result = removeInPage();
    break;
  case 'start':
    result = startService();
    break;
  case 'status':
    result = { serviceRunning: serviceRunning(), inpage: inPageStatus(), state: readJson(STATE_PATH, null) };
    break;
  default:
    result = { ok: false, error: `unknown command: ${command}` };
}
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
if (result?.ok === false) process.exitCode = 1;
