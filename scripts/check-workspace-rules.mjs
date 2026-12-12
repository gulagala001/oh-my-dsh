import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { packageAuditFile, syncAuditFunction } from './git-history.mjs';
import { siblingRepos } from './workspace.mjs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const LEGACY_LITERAL_RE = /\btrisoul[-_]x\b|\btrisoul\b/i;
const BANNED_TRACKED_PATH_RE = /(?:^|\/)(?:AGENTS|CLAUDE|AI_README|PLAN|REFERENCE|PROMPT_(?:MAINTENANCE|CHANGES))\.md$|(?:^|\/)(?:plugins\/[^/]+\/)?docs\/(?:releases|documentation|plan|verification)\.md$|(?:^|\/)\.local(?:\/|$)/i;
const BULK_KILL_RE = /(?:^|[^\w-])(?:pkill|killall)\b/;
const DIVIDER_BANNER_RE = /^\s*\/\/\s*[-=─═*#]{4,}/;
const STALE_PROCESS_COMMENT_RE = /拍板文案|carried over from the earlier OMD|对齐本仓\s*run_verify\s*前例|本轮(?:完整|核验|验证|修复|改动|工作|交付|发行)/i;
const TODO_COMMENT_RE = /^\s*(?:\/\/|\/\*|\*)\s*(?:TODO|FIXME|HACK|XXX)\b(?!\(#\d+\))/;

export function checkLegacyIdentityText(relPath, content) {
  if (relPath === 'src/legacy-identity.mjs') return [];
  const errors = [];
  for (const [idx, line] of content.split('\n').entries()) {
    if (LEGACY_LITERAL_RE.test(line)) {
      errors.push(`${relPath}:${idx + 1}: hardcoded legacy identity literal outside src/legacy-identity.mjs`);
    }
  }
  return errors;
}

export function checkCommentHygieneText(relPath, content) {
  const errors = [];
  for (const [idx, line] of content.split('\n').entries()) {
    const trimmed = line.trim();
    if (DIVIDER_BANNER_RE.test(line)) {
      errors.push(`${relPath}:${idx + 1}: decorative ASCII divider banner comment`);
    } else if (TODO_COMMENT_RE.test(line)) {
      errors.push(`${relPath}:${idx + 1}: unresolved TODO/FIXME/HACK marker in production source`);
    } else if ((trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) && STALE_PROCESS_COMMENT_RE.test(line)) {
      errors.push(`${relPath}:${idx + 1}: stale internal process comment in production source`);
    }
  }
  return errors;
}

export function checkBulkProcessKillText(relPath, content) {
  const errors = [];
  for (const [idx, line] of content.split('\n').entries()) {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('#')) continue;
    if (BULK_KILL_RE.test(line)) {
      errors.push(`${relPath}:${idx + 1}: forbidden bulk process kill (pkill/killall); track and terminate owned PIDs only`);
    }
  }
  return errors;
}

export function checkTrackedPaths(paths, { branch = '' } = {}) {
  const errors = [];
  for (const rel of paths) {
    if (rel.startsWith('test/fixtures/') && !rel.includes('/.local/')) continue;
    if (BANNED_TRACKED_PATH_RE.test(rel)) {
      errors.push(`forbidden tracked internal/retired file: ${rel}`);
    }
    if ((branch === 'main' || branch === 'HEAD') && /^(?:plugins\/[^/]+\/)?lib\//.test(rel)) {
      errors.push(`compiled build output must not be tracked on main: ${rel}`);
    }
  }
  return errors;
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
// Include new source/tests before staging. Ignore local, untracked editor instructions.
function inventory(dir) {
  return git(dir, 'ls-files', '--cached', '--others', '--exclude-standard', '-z')
    .split('\0').filter(path => path && existsSync(resolve(dir, path)));
}

function checkScripts(dir, paths, prefix = '') {
  const errors = [];
  for (const path of paths) {
    if (!/^(?:scripts|tests?)\/.*\.(?:mjs|cjs|js|ts|sh|py)$/.test(path)) continue;
    if (!prefix && ['scripts/check-workspace-rules.mjs', 'test/workspace-rules.test.mjs'].includes(path)) continue;
    errors.push(...checkBulkProcessKillText(prefix + path, readFileSync(resolve(dir, path), 'utf8')));
  }
  return errors;
}

export function runWorkspaceRuleChecks(repoRoot = root, { siblings = true } = {}) {
  const branch = git(repoRoot, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
  const files = inventory(repoRoot);
  const version = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'))).version;
  const release = branch === 'HEAD' && git(repoRoot, 'tag', '--points-at', 'HEAD').split('\n').includes('v' + version);
  const errors = checkTrackedPaths(files, { branch: release ? 'release' : branch });
  // Only upstream snapshots are exempt. A new source.json elsewhere does not
  // disable checking its entire directory. Git paths are POSIX on Windows too.
  for (const path of files) {
    if (!/^src\/.*\.(?:mjs|cjs|js|ts|tsx|jsx)$/.test(path) || /^src\/(?:metering\/native|prompt-styles\/upstream)\//.test(path)) continue;
    const content = readFileSync(resolve(repoRoot, path), 'utf8');
    errors.push(...checkLegacyIdentityText(path, content), ...checkCommentHygieneText(path, content));
  }
  errors.push(...checkScripts(repoRoot, files));
  const canonical = readFileSync(resolve(repoRoot, 'scripts/check-docs.mjs'), 'utf8');
  let siblingsChecked = 0;
  for (const name of siblings ? siblingRepos : []) {
    const dir = resolve(repoRoot, '..', name);
    if (!existsSync(resolve(dir, '.git')) || !existsSync(resolve(dir, 'package.json'))) continue;
    siblingsChecked++;
    const target = resolve(dir, 'scripts/check-docs.mjs');
    if (!existsSync(target) || readFileSync(target, 'utf8') !== canonical)
      errors.push(`${name}/scripts/check-docs.mjs differs from the canonical checker. Run node scripts/sync-docs-kit.mjs --check`);
    const audit = packageAuditFile(name);
    if (audit) {
      const source = readFileSync(resolve(dir, audit), 'utf8');
      if (source !== syncAuditFunction(source)) errors.push(name + '/' + audit + ' differs from scripts/git-history.mjs. Run node scripts/sync-docs-kit.mjs');
    }
    const other = inventory(dir);
    errors.push(...checkTrackedPaths(other).map(error => `${name}/${error}`), ...checkScripts(dir, other, name + '/'));
  }
  const themeAppearanceDir = resolve(repoRoot, '..', 'dsh-theme-plugin', 'vendor', 'appearance');
  let appearanceChecked = 0;
  if (siblings && existsSync(themeAppearanceDir)) {
    function walkAppearance(dir) {
      for (const ent of readdirSync(dir, { withFileTypes: true })) {
        const full = resolve(dir, ent.name);
        if (ent.isDirectory()) { walkAppearance(full); continue; }
        const rel = relative(themeAppearanceDir, full).replaceAll('\\', '/');
        const srcFull = resolve(repoRoot, rel);
        appearanceChecked++;
        if (!existsSync(srcFull)) {
          errors.push(`dsh-theme-plugin/vendor/appearance/${rel}: missing in oh-my-dsh`);
        } else if (sha256File(srcFull) !== sha256File(full)) {
          errors.push(`dsh-theme-plugin/vendor/appearance/${rel}: byte mismatch with oh-my-dsh/${rel}; run sync-appearance.mjs`);
        }
      }
    }
    walkAppearance(themeAppearanceDir);
  }

  return { errors, trackedCount: files.length, siblingsChecked, appearanceChecked };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = runWorkspaceRuleChecks(root, { siblings: !process.argv.includes('--local') });
  if (result.errors.length) {
    console.error(result.errors.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(`Workspace rules passed (${result.trackedCount} source files, ${result.siblingsChecked} sibling repos, ${result.appearanceChecked} appearance files).`);
  }
}
