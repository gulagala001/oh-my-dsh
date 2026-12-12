import { isMap, parseDocument, stringify } from 'yaml';

function frontmatter(text) {
  const opening = /^---[ \t]*\r?\n/.exec(text);
  if (!opening) return;
  const rest = text.slice(opening[0].length);
  const closing = /^---[ \t]*(?:\r?\n|$)/m.exec(rest);
  if (!closing) return;
  return { yaml: rest.slice(0, closing.index).replace(/\r?\n$/, ''),
    body: rest.slice(closing.index + closing[0].length), newline: opening[0].endsWith('\r\n') ? '\r\n' : '\n' };
}

/** Split Markdown with YAML frontmatter; `data` is null when there is none. */
export function splitFrontmatter(text) {
  const match = frontmatter(text);
  if (!match) return { data: null, yaml: '', body: text };
  const document = parseDocument(match.yaml);
  if (document.errors.length) throw Object.assign(Error(document.errors[0].message), { code: 'invalid-frontmatter' });
  const data = document.toJS() ?? {};
  if (typeof data !== 'object' || Array.isArray(data)) throw Object.assign(Error('Frontmatter must be a mapping'), { code: 'invalid-frontmatter' });
  return { data, yaml: match.yaml, body: match.body };
}

/** Rewrite top-level keys in place, keeping comments, order and the body; `undefined` removes a key. */
export function updateFrontmatter(text, changes) {
  const match = frontmatter(text);
  const document = parseDocument(match ? match.yaml : '');
  if (document.errors.length) throw Object.assign(Error(document.errors[0].message), { code: 'invalid-frontmatter' });
  if (!document.contents) document.contents = document.createNode({});
  if (!isMap(document.contents)) throw Object.assign(Error('Frontmatter must be a mapping'), { code: 'invalid-frontmatter' });
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) document.delete(key); else document.set(key, value);
  }
  const yaml = document.toString().trimEnd();
  const body = match ? match.body : text;
  const newline = match?.newline ?? '\n';
  return ['---', yaml.replaceAll('\n', newline), '---', body].join(newline);
}

export function composeFrontmatter(data, body) {
  const fields = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined && value !== ''));
  if (!Object.keys(fields).length) return `${body.trim()}\n`;
  return `---\n${stringify(fields).trimEnd()}\n---\n\n${body.trim()}\n`;
}
