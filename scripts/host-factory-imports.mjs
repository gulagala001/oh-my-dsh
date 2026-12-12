import { parse } from 'acorn';
import { readFile, writeFile } from 'node:fs/promises';

// Keep import() lazy while routing it through the owning DSH Loader tree.
// Lowering it to require() makes the factory preload platform-only native addons.
export async function finishHostFactory(result, file) {
  const code = await readFile(file, 'utf8');
  const edits = [];
  // Source comments retain the manifest path, independent of the build cache.
  const cache = '// .cache/dsh-inputs/';
  function onComment(block, text, start) {
    if (!block && code.startsWith(cache, start)) edits.push([start, cache.length, '// vendor/dsh/']);
  }
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'ImportExpression') {
      if (!code.startsWith('import', node.start)) throw Error('Unexpected dynamic import output');
      edits.push([node.start, 6, 'importHostModule']);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  };
  visit(parse(code, { ecmaVersion: 'latest', sourceType: 'module', onComment }));
  if (edits.length) {
    let cursor = 0, output = '';
    for (const [start, size, text] of edits.sort((a, b) => a[0] - b[0])) {
      output += code.slice(cursor, start) + text;
      cursor = start + size;
    }
    await writeFile(file, output + code.slice(cursor));
  }
  return [...new Set(Object.values(result.metafile.outputs).flatMap(output =>
    output.imports.filter(item => item.external && item.kind !== 'dynamic-import').map(item => item.path)))];
}
