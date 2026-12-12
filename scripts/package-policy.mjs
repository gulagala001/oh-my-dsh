import { createHash } from 'node:crypto';
import { derived } from './host-inputs.mjs';
// Runtime archives omit website media and maintainer-only tools. Source and
// published documentation retain them; vendored runtime snapshots stay whole.
import { documentLinks, visibleMarkdown } from './documentation-links.mjs';

export const isRuntimeExcluded = path => /(?:^|\/)__pycache__\/|\.py[co]$/i.test(path) || /^(?:docs\/images\/|docs\/index(?:_EN)?\.html$|docs\/site\/.*\.(?:css|js)$|scripts\/(?:tool-performance\/|simulator\/|simulate\.mjs$|build-docs\.mjs$|plugin-submissions\.mjs$)|euler-neon-fluid\.html$)/.test(path);

export function assertPackageScope(paths) {
  const unexpected = paths.filter(isRuntimeExcluded);
  if (unexpected.length) throw new Error('Non-runtime files in OMD package: ' + unexpected.join(', '));
}

// OMD embeds the classic client in lib/client.js. Every other file in
// this target's reviewed inventory must also survive npm's inclusion rules.
export function assertBundledOpenCU(paths, files) {
  const prefix = 'vendor/opencu/';
  const expected = new Set(Object.keys(files));
  expected.delete('lib/client.js');
  for (const path of paths) if (path.startsWith(prefix) && !expected.delete(path.slice(prefix.length)))
    throw Error('Unexpected packed OpenCU member: ' + path);
  if (expected.size) throw Error('Missing packed OpenCU member: ' + expected.values().next().value);
}

export function assertPackageEntrypoints(paths, pkg, { licenseFile = 'LICENSE' } = {}) {
  const targets = value => typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(targets) : [];
  const required = ['package.json', licenseFile, ...targets(pkg.main), ...targets(pkg.exports), ...targets(pkg.dsh?.bundle?.patch)];
  for (const target of new Set(required)) {
    const path = target.replace(/^\.\//, '');
    if (!path || path.startsWith('/') || path.includes('\\') || path.split('/').includes('..')) throw Error('Invalid package entrypoint: ' + target);
    const pattern = new RegExp('^' + path.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+') + '$');
    if (!paths.some(file => pattern.test(file))) throw Error('Missing package entrypoint: ' + target);
  }
}

// Verify the files users actually receive. Source-tree link checks alone
// cannot catch an npm exclusion that leaves a packaged guide pointing nowhere.
export function assertPackageDocumentation(paths, read) {
  const files = new Set(paths), failures = [];
  for (const file of paths) {
    if (!/\.md$/i.test(file) || /^(?:vendor|plugins|src)\//.test(file)) continue;
    for (const target of documentLinks(visibleMarkdown(read(file).toString('utf8')))) {
      if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(target)) continue;
      const path = decodeURIComponent(new URL(target, `https://docs.invalid/${file}`).pathname).slice(1);
      if (!files.has(path) && !paths.some(name => name.startsWith(path.replace(/\/$/, '') + '/'))) failures.push(`${file} -> ${target}`);
    }
  }
  if (failures.length) throw Error('Missing packaged documentation targets: ' + failures.join(', '));
}

// Source snapshots and the built client must describe the same package. The
// SDK-only inputs live in the verified build cache, outside the runtime tar.
const snapshots = ['vendor/dsh', 'vendor/btw', 'vendor/response-id-reuse', 'vendor/rewind',
  'vendor/unharnessed', 'vendor/workflow', 'plugins/deepseek-workbench', 'plugins/dsh-extensions'];
export function assertEmbeddedPackages(paths, read, built = true) {
  const packed = new Set(paths);
  const verify = (path, digest, optional = false) => {
    if (!packed.has(path)) {
      if (optional) return;
      throw Error('Missing embedded file: ' + path);
    }
    if (createHash('sha256').update(read(path)).digest('hex') !== digest) throw Error('Embedded file differs from snapshot: ' + path);
  };
  let host;
  for (const folder of snapshots) {
    const file = folder + '.json', prefix = folder + '/';
    if (!packed.has(file)) throw Error('Missing embedded manifest: ' + file);
    const { files, factories } = JSON.parse(read(file));
    if (!files || typeof files !== 'object' || Array.isArray(files) || !Object.keys(files).length) throw Error('Invalid embedded manifest: ' + file);
    if (folder === 'vendor/dsh') host = files;
    for (const path of paths) {
      if (path.startsWith(prefix) && !Object.hasOwn(files, path.slice(prefix.length))) throw Error('Unexpected embedded file: ' + path);
    }
    for (const [name, digest] of Object.entries(files)) {
      const shared = folder === 'vendor/workflow' && name.startsWith('vendor/dsh/')
        && derived(name.slice(11)) && host[name.slice(11)] === digest;
      verify(prefix + name, digest, shared || folder === 'vendor/dsh' && derived(name)
        || !built && folder.startsWith('plugins/') && name === 'lib/client.js');
    }
    if (folder === 'vendor/workflow') {
      for (const name of ['workflow-ptc', 'workflow-spawn', 'tool-workflow']) {
        const file = name + '.factory.mjs';
        verify('lib/workflow/' + file, factories?.[file], !built);
      }
    }
  }
}
