import { runUserPromptHook } from '../lib/prompt.mjs';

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

const output = runUserPromptHook({ input });
if (output) process.stdout.write(`${output}\n`);
