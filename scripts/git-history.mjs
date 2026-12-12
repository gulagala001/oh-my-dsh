// This function ships inline in independently installable package checks.
// Keep dependencies local except for the caller's execFileSync import.
import { execFileSync } from 'node:child_process';

export function auditHistory(root, commits, objects, checkPath, checkBytes) {
  const max = 128 * 1024 * 1024;
  const git = (args, lines = [], encoding = 'utf8') => execFileSync('git', args, {
    cwd: root, input: lines.length ? lines.join('\n') + '\n' : '', encoding, maxBuffer: max + 1024,
  });
  // For a complete ancestry every path and mode was introduced by a root
  // or a change against a parent. Check names BEFORE deduplicating blobs.
  // Include all parents of merges and additions under new names.
  const changes = git(['diff-tree', '--stdin', '--root', '-m', '-r', '--no-renames', '--no-abbrev',
    '--no-ext-diff', '--raw', '--diff-filter=AMT', '-z'], commits).split('\0');
  if (changes.pop() !== '') throw Error('Incomplete Git history');
  const payloads = new Map(commits.map(id => [id, ['commit', 'Commit ' + id]]));
  let revision;
  for (let i = 0; i < changes.length; i++) {
    if (payloads.has(changes[i])) { revision = changes[i]; continue; }
    const entry = /^:\d+ (\d+) [a-f0-9]+ ([a-f0-9]+) [AMT]$/.exec(changes[i]);
    const path = changes[++i];
    if (!revision || !entry || !path) throw Error('Malformed Git change in ' + revision);
    checkPath(path, 'History ' + revision);
    if (entry[1] !== '100644' && entry[1] !== '100755') throw Error('History ' + revision + ': non-file public entry ' + path);
    objects.set(entry[2], path);
  }
  for (const [oid, path] of objects) payloads.set(oid, ['blob', 'Historical file ' + path]);
  const tags = git(['for-each-ref', '--format=%(objectname) %(objecttype) %(refname)', 'refs/tags']).trim().split('\n').filter(Boolean);
  for (const line of tags) {
    const [id, type, ref] = line.split(' ');
    if (type === 'commit') continue;
    if (type !== 'tag') throw Error('Only commit tags may be published: ' + ref);
    payloads.set(id, ['tag', 'Tag ' + ref]);
  }
  const ids = [...payloads.keys()];
  const peeled = tags.filter(line => line.includes(' tag ')).map(line => line.split(' ')[0] + '^{}');
  const info = git(['cat-file', '--batch-check'], [...ids, ...peeled]).trimEnd().split('\n');
  for (const line of info.slice(ids.length)) if (!/^[a-f0-9]+ commit \d+$/.test(line)) throw Error('Only commit tags may be published');
  if (info.length !== ids.length + peeled.length && ids.length + peeled.length) throw Error('Incomplete Git inventory');
  // Bound the buffer by decoded size, not by the number of objects. Verify
  // the framing as binary data so embedded NULs and newlines remain intact.
  for (let i = 0; i < ids.length;) {
    const begin = i;
    let total = 0;
    while (i < ids.length) {
      const [id, type, size] = info[i].split(' ');
      if (id !== ids[i] || type !== payloads.get(id)[0] || !/^\d+$/.test(size) || Number(size) > max) throw Error('Invalid Git object ' + ids[i]);
      const length = info[i].length + 2 + Number(size);
      if (total && total + length > 32 * 1024 * 1024) break;
      total += length;
      i++;
    }
    const data = git(['cat-file', '--batch'], ids.slice(begin, i), null);
    if (data.length !== total) throw Error('Incomplete Git batch');
    let offset = 0;
    for (let j = begin; j < i; j++) {
      const start = offset + info[j].length + 1, end = start + Number(info[j].split(' ')[2]);
      if (data.toString('ascii', offset, start) !== info[j] + '\n' || data[end] !== 10) throw Error('Invalid Git batch framing');
      checkBytes(data.subarray(start, end), payloads.get(ids[j])[1]);
      offset = end + 1;
    }
  }
}

// Package checks run in independent repositories before any dependencies
// have been installed. Keep their Git routine self-contained and in sync.
const auditConsumers = new Set(['deepseek-workbench', 'dsh-btw-plugin', 'dsh-extensions', 'dsh-persona-plugin',
  'dsh-response-id-reuse', 'dsh-theme-plugin', 'dsh-unharnessed', 'rewind', 'workflow']);
export function packageAuditFile(name) {
  if (auditConsumers.has(name)) return 'scripts/' + (name === 'dsh-theme-plugin' || name === 'rewind' ? 'check-package' : 'check-public-files') + '.mjs';
}

export function syncAuditFunction(source) {
  const start = source.indexOf('function auditHistory(');
  const end = source.indexOf('\n}\n', start);
  if (start < 0 || end < 0 || !source.slice(end).includes('auditHistory(root, commits, objects, checkPath, checkBytes);'))
    throw Error('Missing package history audit boundary');
  return source.slice(0, start) + auditHistory.toString() + source.slice(end + 2);
}
