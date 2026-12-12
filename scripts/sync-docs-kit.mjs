// Keep the standalone documentation and package checks synchronized.
import { packageAuditFile, syncAuditFunction } from './git-history.mjs';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
import { siblingRepos } from './workspace.mjs';
const source = readFileSync(resolve(root, 'scripts/check-docs.mjs'), 'utf8');
const check = process.argv.includes('--check');
let stale = 0;
for (const name of siblingRepos) {
  const target = resolve(root, '..', name, 'scripts/check-docs.mjs');
  if (!existsSync(resolve(target, '../..', 'package.json'))) { console.warn(`skip ${name}: repository not found`); continue; }
  const audit = packageAuditFile(name);
  const inputs = [[target, source]];
  if (audit) {
    const path = resolve(root, '..', name, audit);
    inputs.push([path, syncAuditFunction(readFileSync(path, 'utf8'))]);
  }
  for (const [path, desired] of inputs) {
    if (existsSync(path) && readFileSync(path, 'utf8') === desired) continue;
    stale++;
    if (check) console.error(path + ' differs from oh-my-dsh');
    else { writeFileSync(path, desired); console.log(path + ' updated'); }
  }
}
if (check && stale) process.exitCode = 1;
else if (check) console.log('All shared checkers match.');
