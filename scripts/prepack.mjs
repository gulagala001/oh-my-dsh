import { prepareVendorInputs } from './vendor-inputs.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const execNode = script => run(process.execPath, script === 'scripts/check-workspace-rules.mjs' ? [script, '--local'] : [script], { cwd: root, maxBuffer: 16 * 1024 * 1024 });

prepareVendorInputs(root);
const metering = await execNode('scripts/build-metering.mjs');
if (metering.stdout) process.stderr.write(metering.stdout);

const checks = [
  'scripts/check-opencu-client-graph.mjs',
  'scripts/check-metering.mjs',
  'scripts/check-tool-contracts.mjs',
  'scripts/check-prompt-styles.mjs',
  'scripts/check-unharnessed.mjs',
  'scripts/check-docs.mjs',
  'scripts/build-credits.mjs',
  'scripts/check-workspace-rules.mjs',
  'scripts/check-public-files.mjs',
];

const results = await Promise.all(checks.map(async script => {
  try { return { script, ...(await execNode(script)) }; }
  catch (err) { throw new Error(`${script} failed:\n${err.stderr || err.stdout || err.message}`); }
}));
for (const { stdout } of results) if (stdout) process.stderr.write(stdout);
