// The inventory is derived from the local Git history. An explicit reference
// is traceability, never a claim that a multi-fix commit is fully tested.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siblingRepos } from './workspace.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const main = 'oh-my-dsh';
const projects = [main, ...siblingRepos];
const directory = name => name === main ? root : resolve(root, '..', name);

export function propertyFiles(cwd) {
  return ['test', 'tests'].flatMap(dir => {
    const path = resolve(cwd, dir);
    if (!existsSync(path)) return [];
    return readdirSync(path).filter(name => /^pbt-.*\.mjs$/.test(name)).sort().map(file => dir + '/' + file);
  });
}

// Keep unclassified subjects visible in JSON. Commits can fix several defects
// or none at all, and subjects alone cannot decide the scope of a regression.
const candidate = /\b(?:fix(?:es|ed|ing)?|bug(?:fix)?|repair|prevent|avoid|resolve|correct|guard|handle|harden|regressions?|recover|isolate|honou?r|respect|reject|restore|retain|preserve|race|cancel|invalid|failure|abort|errors?|unblock|stop|missing|stale|broken|leak|fails?|retry|revert|allow|fallback|safely|safety|crash|dedup(?:licate)?|clean up|enforce|dispose|durable|idempoten\w*|block|refuse|invariant|remediate|drain|scope|in-flight|ensure|immutable|lost|timeout|drift|rollback|audit)\b|修复|恢复|修正|改正|防止|解决|兼容|避免|丢失|失败|错误|故障|还原|清理|撤销|隔离|回归/i;
export function parseHistory(log) {
  const parts = log.split('\0'), entries = [];
  for (let i = 1; i < parts.length; i += 2) {
    const id = parts[i], [subject, ...paths] = parts[i + 1].split('\n');
    const tests = paths.filter(path => /^(?:tests?|e2e|__tests__)\/|\.(?:test|spec)\./.test(path));
    entries.push({ id, subject, candidate: candidate.test(subject), tests, properties: [] });
  }
  return entries;
}

export function linkProperties(entries, files, project, crossProject = false) {
  const prefixes = Map.groupBy(entries, entry => entry.id.slice(0, 7));
  for (const [file, source] of files) {
    for (const [index, line] of source.split('\n').entries()) {
      if (!/^\s*(?:\/\/|\*|test\s*\()/.test(line)) continue;
      for (const [, owner, prefix] of line.matchAll(/(?:\b([a-z][a-z0-9-]+)#)?\b([a-f0-9]{7,40})\b/g)) {
        if (owner ? owner !== project : crossProject) continue;
        const matches = prefixes.get(prefix.slice(0, 7))?.filter(entry => entry.id.startsWith(prefix));
        if (matches?.length === 1) {
          const location = file + ':' + (index + 1);
          if (!matches[0].properties.includes(location)) matches[0].properties.push(location);
        }
      }
    }
  }
  return entries;
}

let shared;
function sharedProperties() {
  return shared ??= propertyFiles(root).map(file => ['../' + main + '/' + file, readFileSync(resolve(root, file), 'utf8')]);
}

function inspect(name, all) {
  const cwd = directory(name);
  if (!existsSync(resolve(cwd, '.git'))) return { name, missing: true };
  const git = args => execFileSync('git', ['-c', 'core.quotePath=false', ...args],
    { cwd, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
  const shallow = git(['rev-parse', '--is-shallow-repository']).trim() === 'true';
  const commits = parseHistory(git(['log', '--no-merges', '--no-renames', '--name-only', '--format=%x00%H%x00%s', all ? '--all' : 'HEAD']));
  const files = propertyFiles(cwd);
  linkProperties(commits, files.map(file => [file, readFileSync(resolve(cwd, file), 'utf8')]), name);
  if (name !== main) linkProperties(commits, sharedProperties(), name, true);
  const likely = commits.filter(c => c.candidate);
  const linked = list => list.filter(c => c.properties.length).length;
  return { name, shallow, files, total: commits.length, linked: linked(commits),
    candidates: likely.length, linkedCandidates: linked(likely), commits };
}

function run(name, required) {
  const cwd = directory(name);
  const files = propertyFiles(cwd);
  if (!files.length) {
    console.log(name + ' 未发现属性测试');
    return !required && !existsSync(resolve(cwd, 'package.json'));
  }
  console.log(name + ' · ' + files.length + ' 个属性测试文件');
  const args = name === main ? ['scripts/test-ci.mjs', 'run', 'properties'] : [
    ...(name === 'opencu' ? ['--experimental-vm-modules'] : []), '--test', ...files,
  ];
  const result = spawnSync(process.execPath, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  return result.status === 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), selected = args.filter(arg => projects.includes(arg));
  const testing = args.includes('--run');
  const flags = testing ? ['--run'] : ['--all', '--json', '--unlinked'];
  if (args.some(arg => !flags.includes(arg) && !projects.includes(arg)))
    throw Error('Usage: history-properties.mjs [--run | --all --json --unlinked] [repository ...]');
  const names = selected.length ? [...new Set(selected)] : projects;
  if (testing) {
    for (const name of names) if (!run(name, selected.length > 0)) process.exitCode = 1;
  } else {
    const report = names.map(name => inspect(name, args.includes('--all')));
    if (args.includes('--unlinked')) for (const row of report) {
      if (row.commits) row.commits = row.commits.filter(commit => commit.candidate && !commit.properties.length);
    }
    if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
    else {
      console.log('本地非合并提交 · 标题筛选仅供排查，引用数不代表缺陷覆盖率');
      for (const row of report) {
        if (row.missing) { console.log(row.name + ' 未检出 Git 历史'); continue; }
        console.log(`${row.name}${row.shallow ? '（浅克隆）' : ''}  ${row.total} 条提交，${row.linked} 条被属性测试引用，${row.candidates} 条候选中 ${row.candidates - row.linkedCandidates} 条待关联`);
        if (args.includes('--unlinked')) for (const { id, subject } of row.commits) console.log('  ' + id.slice(0, 8) + ' ' + subject);
      }
    }
  }
}
