import {execFileSync} from 'node:child_process';
import { unpackReport } from './npm-pack.mjs';
import {fileURLToPath} from 'node:url';
import {readFileSync, existsSync} from 'node:fs';
import { prepareVendorInputs } from './vendor-inputs.mjs';
import { assertEmbeddedPackages, assertPackageScope, assertPackageDocumentation, assertBundledOpenCU, assertPackageEntrypoints } from './package-policy.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
const license=readFileSync(new URL('../LICENSE',import.meta.url),'utf8');
if(pkg.license!=='MIT'||!license.startsWith('MIT License\n'))throw Error('OMD-owned code must retain its declared MIT license');
const forbidden=p=> /(?:^|\/)(?:AGENTS|CLAUDE|AI_README|PLAN|REFERENCE|COMPONENT-ALLOCATION|.*HANDOFF|PROMPT_(?:MAINTENANCE|CHANGES))\.md$/i.test(p) || /(?:^|\/)(?:\.local|\.codegraph|work|data|test-results|playwright-report|vendor\/rea)(?:\/|$)/.test(p) || /(?:^|\/)(?:codegraph\.json|\.env(?:\.[^/]*)?|[^/]+\.log)$/.test(p)&&!p.endsWith('.env.example');
const check=(paths,label)=>{const bad=paths.filter(forbidden);if(bad.length)throw Error(label+': '+bad.join('\n'));};
const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:64*1024*1024});
check(git(['ls-files','--cached','--others','--exclude-standard','-z']).split('\0').filter(Boolean),'Git public files');
// Inspect changed paths in one walk, including files removed later in the same
// branch and both parents of merges. A local-only clone checks all its history.
const base = git(['for-each-ref', '--format=%(objectname)', 'refs/remotes/origin/main']).trim();
const range = base ? base + '..HEAD' : 'HEAD';
check(git(['log', '--root', '--no-renames', '-m', '--format=', '--name-only', '--diff-filter=AMT', '-z', range])
  .split('\0').filter(Boolean), 'New history ' + range);
prepareVendorInputs(root);
const packArgs = ['pack', '--ignore-scripts', '--dry-run', '--json'];
const npm = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'npm';
const npmArgs = process.platform === 'win32' ? ['/d', '/c', 'npm.cmd', ...packArgs] : packArgs;
const packed = unpackReport(execFileSync(npm,npmArgs,{cwd:root,encoding:'utf8',maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']}));
const files = packed.files.map(file => file.path);
check(files, 'Actual npm package');
assertPackageScope(files);
assertEmbeddedPackages(files, file => readFileSync(new URL('../' + file, import.meta.url)), existsSync(new URL('../lib/client.js', import.meta.url)));
assertPackageDocumentation(files, file => readFileSync(new URL('../' + file, import.meta.url)));
assertBundledOpenCU(files, JSON.parse(readFileSync(new URL('../vendor/opencu.json', import.meta.url))).files);
if (existsSync(new URL('../lib/client.js', import.meta.url))) assertPackageEntrypoints(files, pkg);
if (!files.includes('LICENSE')) throw Error('Actual package is missing the OMD license');
console.log(`Public files/history/package passed (${packed.files.length} package files).`);
