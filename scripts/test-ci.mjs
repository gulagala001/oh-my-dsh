import { existsSync, readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { spawnSync } from 'node:child_process';

// New regressions join core by default. Only split tests with extra runtime inputs.
const browser = new Set([
  'glyph-workbench', 'pbt-appearance-browser', 'plugin-preflight-page', 'process-header-layout', 'sidebar-presentation', 'window-chrome',
]);
const external = new Set([
  ...browser,
  'opencu-native-package', 'opencu-static-zip-delivery', 'ptc-native-lifecycle',
]);
const builtChecks = new Set(['opencu-delivery', 'titlebar-clearance', 'job-wait-cancel']);
const prebuilt = process.argv.includes('--built');
const [command = 'run', suite = 'core', ...extra] = process.argv.slice(2).filter(arg => arg !== '--built');
if (!['core', 'properties', 'browser'].includes(suite) || extra.length) throw Error('Unknown suite or arguments');
const tests = readdirSync('test').filter(file => file.endsWith('.test.mjs')).sort();
const files = tests.filter(file => {
  const name = file.slice(0, -'.test.mjs'.length);
  if (suite === 'browser') return browser.has(name);
  if (suite === 'properties') return name.startsWith('pbt-');
  return !external.has(name) && (prebuilt || !builtChecks.has(name));
}).map(file => 'test/' + file);
if (!files.length) throw Error(`No tests found in ${suite}`);
if (command === 'list') console.log(JSON.stringify(files));
else if (command === 'run') {
  if (prebuilt) {
    if (!existsSync('lib/host/metering-version.mjs') || !existsSync('lib/client.js')) throw Error('Run npm run build before using --built');
  } else if (suite !== 'browser') {
    if (suite === 'core') (await import('./host-inputs.mjs')).prepareHostInputs();
    const build = spawnSync(process.execPath, ['scripts/build-metering.mjs'], { stdio: 'inherit' });
    if (build.status !== 0) throw build.error ?? Error('Metering build failed');
  }
  const concurrency = Math.max(1, Math.min(8, Math.trunc(Number(process.env.OMD_TEST_CONCURRENCY)) || (availableParallelism() - 1)));
  const result = spawnSync(process.execPath, ['--test', `--test-concurrency=${concurrency}`, ...files], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} else throw Error('Usage: test-ci.mjs run/list core|properties|browser [--built]');
