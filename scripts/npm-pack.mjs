// npm has returned an array, a package-name keyed object and a single record.
// All OMD pack callers request one package. Never silently pick a workspace.
export function unpackReport(output) {
  const value = JSON.parse(output);
  const entries = typeof value?.filename === 'string' ? [value] : Object.values(value ?? {});
  const [entry] = entries;
  if (entries.length !== 1 || typeof entry?.filename !== 'string' || !/^[^/\\\0]+\.tgz$/.test(entry.filename)
    || !Array.isArray(entry.files) || entry.files.some(file => typeof file?.path !== 'string' || !file.path)) {
    throw Error('Expected exactly one complete npm pack --json report');
  }
  return entry;
}
