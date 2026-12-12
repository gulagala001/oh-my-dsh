// Reconcile the update feed on the default branch with complete, public release assets.
import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {nativeRelease,compareVersions, releaseHostVersion, releaseProductVersion, validateManifest, versionStatus} from '../src/version.mjs';

const repo = 'gulagala001/oh-my-dsh';
const releaseRoot = 'https://github.com/' + repo + '/releases';
const identity = version => {
  try { return releaseProductVersion(version); }
  catch { return null; }
};
const linkedRelease = (version, severity = 'normal') => ({
  version, severity, unpublished: false, title: 'Oh My DSH ' + identity(version), notes: [],
  releaseNotes: releaseRoot + '/tag/v' + version,
});
const publicBytes = async url => {
  const response = await fetch(url, {signal: AbortSignal.timeout(30000)});
  if (!response.ok) throw Error('Cannot read release asset ' + url + ' (HTTP ' + response.status + ')');
  return response.text();
};

export async function reconcile(feed, releases, readAsset = publicBytes, eventTag = '', report = message => { throw Error(message); }) {
  const rows = new Map([...feed.releases, ...(feed.nativeReleases ?? [])].map(row => [row.version, {...row}]));
  const seen = new Set();
  const invalid = new Set();
  for (const release of releases) {
    if (typeof release?.tag_name !== 'string' || !/^v[0-9]/.test(release.tag_name) || release.draft || release.prerelease) continue;
    const version = release.tag_name.slice(1), product = identity(version);
    if (!product) continue;
    const file = 'oh-my-dsh-' + version + '.tgz', base = releaseRoot + '/download/' + release.tag_name + '/';
    const assets = new Map();
    for (const item of Array.isArray(release.assets) ? release.assets : []) {
      if (typeof item?.name === 'string') assets.set(item.name, assets.has(item.name) ? null : item);
    }
    // Pre-rename archives use another package name and their historical feed policy.
    if (!assets.has(file) && compareVersions(product,'1.0.0') < 0) continue;
    const names = [file,'metadata.json','SHA256SUMS'];
    const ready = names.every(name => assets.get(name)?.state === 'uploaded' && assets.get(name).browser_download_url === base + name);
    if (!ready || !/^sha256:[a-f0-9]{64}$/.test(assets.get(file)?.digest ?? '')) {
      invalid.add(version);
      report('Incomplete updater attachments on ' + release.tag_name);
      continue;
    }
    const row = rows.get(version);
    if (!row || row.unpublished || release.tag_name === eventTag) {
      let raw, sums;
      try {
        [raw,sums] = await Promise.all([readAsset(base+'metadata.json'),readAsset(base+'SHA256SUMS')]);
      } catch (error) {
        report('Could not verify ' + version + ': ' + error.message);
        if (row && !row.unpublished) seen.add(version);
        continue;
      }
      let meta;
      try { meta = JSON.parse(raw); } catch { meta = null; }
      const hash = assets.get(file).digest.slice(7);
      if (meta?.schema !== 1 || meta.name !== 'oh-my-dsh' || meta.version !== version || meta.file !== file ||
        meta.filename !== file || meta.sha256 !== hash || !/^[a-f0-9]{40}$/.test(meta.sourceCommit) ||
        !sums.split(/\r?\n/).includes(hash + '  ' + file)) {
        invalid.add(version);
        report('Updater metadata mismatch on ' + version);
        continue;
      }
    }
    seen.add(version);
    if (row) { if (row.unpublished) row.unpublished = false; }
    else rows.set(version, linkedRelease(version));
  }
  // Modern withdrawn releases must stop appearing as installable. Keep draft notes.
  for (const row of rows.values()) {
    const product = identity(row.version);
    if (invalid.has(row.version) || (product && compareVersions(product,'1.0.0')>=0 && !seen.has(row.version))) row.unpublished=true;
  }
  const ordered = [...rows.values()].filter(row=>seen.has(row.version)).sort((a,b)=>compareVersions(identity(b.version),identity(a.version)) || compareVersions(b.version,a.version));
  const newestByHost = new Map();
  for (const row of ordered) {
    const host = releaseHostVersion(row.version);
    if (!newestByHost.has(host)) newestByHost.set(host, row.version);
  }
  const keep = new Set(newestByHost.values());
  // Installed 1.8.1 constructs the URL and checks the returned identity literally.
  for (const rc of [3,4,5]) {
    const host='0.2.2-rc.'+rc, bridge=host+'.omd.1.9.0';
    if (!seen.has(bridge)) report('Missing published 1.8.1 upgrade route for '+host);
    keep.add(bridge);
  }
  const result = {...feed,releases:[...ordered,...[...rows.values()].filter(row=>!seen.has(row.version))]};
  const split = () => {
    const { nativeReleases: previous, ...legacy } = result;
    const native = result.releases.filter(row => nativeRelease(row.version));
    if (!native.length) return legacy;
    return { ...legacy, releases: result.releases.filter(row => !nativeRelease(row.version)), nativeReleases: native };
  };
  const serialize = () => JSON.stringify(split(),null,2)+'\n';
  // 1.8.1 reads at most 500 rows and 256 KiB. Retain each host's newest update and the migration entries.
  const limit = 256 * 1024, removed = new Set();
  // Measure an entry at the exact JSON nesting/indentation used in the
  // feed, including its comma. Re-encoding the entire feed per row is quadratic.
  const rowBytes = row => Buffer.byteLength(JSON.stringify({ releases: [null, row] }, null, 2)) - overhead;
  const overhead = Buffer.byteLength(JSON.stringify({ releases: [null] }, null, 2));
  let bytes = Buffer.byteLength(serialize());
  for (let i = result.releases.length - 1; i >= 0 && (result.releases.length - removed.size > 500 || bytes > limit); i--) {
    const row = result.releases[i];
    if (!seen.has(row.version) || keep.has(row.version)) continue;
    removed.add(row);
    bytes -= rowBytes(row);
  }
  if (removed.size) {
    // A subsequent reconciliation would rediscover old releases as compact
    // links. Fill any remaining space with those very same links now, keeping
    // complete newer entries and their original notes intact.
    const links = new Map();
    for (const row of [...removed].reverse()) {
      if (result.releases.length - removed.size + links.size >= 500) break;
      const link = linkedRelease(row.version, row.severity), size = rowBytes(link);
      if (bytes + size > limit) break;
      bytes += size;
      links.set(row, link);
    }
    result.releases = result.releases.flatMap(row => !removed.has(row) ? [row] : links.has(row) ? [links.get(row)] : []);
  }
  if (result.releases.length > 500 || Buffer.byteLength(serialize()) > limit)
    throw Error('Cannot fit the update feed without removing a required migration');
  const published = split();
  const checked=validateManifest(published);
  for(const rc of [3,4,5]){
    const host='0.2.2-rc.'+rc;
    const status=versionStatus(host+'.omd.1.9.0',checked,{hostVersion:host});
    if(!seen.has(status.latestVersion)) report('Latest update has no public package for '+host);
  }
  return published;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file=new URL('../release-manifest.json',import.meta.url);
  const raw=await readFile(file,'utf8');
  const pages=JSON.parse(execFileSync('gh',['api','--paginate','--slurp','repos/'+repo+'/releases?per_page=100'],{encoding:'utf8',maxBuffer:64*1024*1024}));
  if (!pages.flat().length) throw Error('GitHub returned an empty release inventory');
  const issues=[];
  const next=JSON.stringify(await reconcile(JSON.parse(raw),pages.flat(),publicBytes,process.env.RELEASE_TAG, m=>issues.push(m)),null,2)+'\n';
  if (next!==raw) {
    if (!process.argv.includes('--write')) throw Error('Release feed is out of date. Run node scripts/sync-release-feed.mjs --write');
    await writeFile(file,next);
  }
  if (issues.length) { console.error(issues.join('\n')); process.exitCode=2; }
}
