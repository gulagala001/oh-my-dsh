import { DatabaseSync } from 'node:sqlite';
import {uploadFiles} from '../browser/upload-files.mjs';
import { randomUUID, timingSafeEqual, createHash } from 'node:crypto';
import { mkdir, readFile, appendFile, writeFile, rename, open, unlink } from 'node:fs/promises';
import { join, resolve, isAbsolute } from 'node:path';
import { ExtensionError, EXTENSION_PATH, PROTOCOL_VERSION, parseTarget, targetId, normalizeAction } from './protocol.mjs';
import { createDeliveryStore } from '../browser/deliveries.mjs';
import { inputReleased, readOperation } from '../protocol.mjs';

const loopback = address => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address);
const failure = (code, message) => new ExtensionError(code, message);

/** Mount handleRequest before the host UI's origin checks; an empty HTTP server is mounted automatically. */
export function createExtensionBackend({ server, token, dataDir, pairing, requestTimeoutMs = 20000 } = {}) {
  if (typeof token !== 'string' || token.length < 24) throw failure('INVALID_TOKEN', 'Use a random token of at least 24 characters.');
  if (!dataDir) throw failure('INVALID_DATA_DIR', 'A private dataDir is required for persistent download events.');
  const dir = resolve(dataDir), eventsFile = join(dir, 'extension-downloads.jsonl');
  const sessions = new Map(), pending = new Map(), downloads = new Map(), eventIds = new Set();
  let history;
  const retirementsFile = join(dir, 'extension-retirements.json');
  const releaseLeases = new Map(), releaseLeasesFile = join(dir, 'extension-release-leases.json');
  const digest = value => createHash('sha256').update(value).digest('hex');
  const connectionKey = ({ instanceId, browserInstanceId, epoch }) => JSON.stringify([instanceId, browserInstanceId, epoch]);
  // Retain exact anti-replay evidence in an indexed, fixed-size digest row.
  // Outstanding leases still carry the full owner and credential until confirmed.
  const address = key => Buffer.from(digest(key), 'hex');
  const proofDigest = lease => Buffer.from(digest(JSON.stringify([lease.origin, lease.credentialDigest, lease.ticketDigest])), 'hex');
  const retired = { has: key => Boolean(history.prepare('SELECT 1 FROM retired WHERE id=?').get(address(key))) };
  function rememberRetired(key, lease) {
    history.prepare('INSERT INTO retired VALUES(?,?) ON CONFLICT(id) DO UPDATE SET proof=coalesce(retired.proof,excluded.proof)')
      .run(address(key), lease ? proofDigest(lease) : null);
  }
  let retirements = Promise.resolve();
  const deliveryStore = createDeliveryStore(dir), importing = new Map(), importErrors = new Map();
  function retainDownload(download) {
    if (download.durableDownloadConsent !== true || download.state !== 'complete' || download.exists === false || !isAbsolute(download.filename || '')) return;
    if (importing.has(download.id)) return importing.get(download.id);
    const work = deliveryStore.then(store => store.importFile(download.filename, { sourceId: download.id,
      url: download.finalUrl ?? download.url, expectedBytes: download.totalBytes ?? download.bytesReceived, attribution: 'browser-wide' }));
    importing.set(download.id, work);
    work.then(() => importErrors.delete(download.id), error => importErrors.set(download.id, error.message))
      .finally(() => importing.delete(download.id));
    return work;
  }
  let closed = false, closing = false, closeWork, needsSeparator = false, persistence = Promise.resolve();
  const ready = (async () => {
    await deliveryStore;
    await mkdir(dir, { recursive: true, mode: 0o700 });
    history = new DatabaseSync(join(dir, 'extension-release-history.sqlite'));
    history.exec('CREATE TABLE IF NOT EXISTS retired(id BLOB PRIMARY KEY, proof BLOB) WITHOUT ROWID');
    try { for (const lease of JSON.parse(await readFile(releaseLeasesFile, 'utf8'))) releaseLeases.set(lease.key, lease); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    try {
      for (const key of JSON.parse(await readFile(retirementsFile, 'utf8'))) rememberRetired(key, releaseLeases.get(key));
      await unlink(retirementsFile);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    let compacted = false;
    for (const key of releaseLeases.keys()) if (retired.has(key)) { releaseLeases.delete(key); compacted = true; }
    if (compacted) await persistPrivate(releaseLeasesFile, [...releaseLeases.values()]);
    let text = '';
    try { text = await readFile(eventsFile, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    needsSeparator = !!text && !text.endsWith('\n');
    for (const line of text.split('\n')) {
      if (!line) continue;
      try { const event = JSON.parse(line); eventIds.add(event.eventId); downloads.set(event.download.id, event.download); }
      catch { /* A crash can leave a partial final JSONL record. */ }
    }
    for (const download of downloads.values()) retainDownload(download);
  })();

  async function persistPrivate(path, value) {
    const temporary = path + '.' + randomUUID() + '.tmp';
    try {
      const file = await open(temporary, 'wx', 0o600);
      try { await file.writeFile(JSON.stringify(value) + '\n'); await file.sync(); } finally { await file.close(); }
      await rename(temporary, path);
    } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  }
  function retirementWork(callback) {
    const work = retirements.catch(() => {}).then(callback);
    // Callers retain the failure; a rejected receipt must not poison shutdown.
    retirements = work.catch(() => {});
    return work;
  }
  async function retireNow(session) {
    const key = connectionKey(session);
    const lease = releaseLeases.get(key);
    rememberRetired(key, lease);
    releaseLeases.delete(key);
  }
  function retire(session) {
    return retirementWork(async () => {
      await retireNow(session);
      await persistPrivate(releaseLeasesFile, [...releaseLeases.values()]);
    });
  }
  async function acceptConnection(session, value, authentication) {
    return retirementWork(async () => {
      if (closed || closing) throw failure('CLOSING', 'Extension backend is shutting down.');
      const receipts = value.releaseReceipts ?? [];
      if (!Array.isArray(receipts) || receipts.length > 500) throw failure('INVALID_RELEASE_RECEIPT', 'At most 500 release receipts are accepted.');
      // A fresh credential or another extension installation cannot certify an old owner.
      for (const receipt of receipts) {
        if (!receipt || typeof receipt !== 'object' || receipt.instanceId !== session.instanceId || typeof receipt.ticket !== 'string' || receipt.ticket.length > 256) throw failure('INVALID_RELEASE_RECEIPT', 'Release receipt ownership is invalid.');
        const key = connectionKey(receipt), lease = releaseLeases.get(key);
        const supplied = {origin:session.origin, credentialDigest:authentication.credentialDigest, ticketDigest:digest(receipt.ticket)};
        const proof = lease ? proofDigest(lease) : history.prepare('SELECT proof FROM retired WHERE id=?').get(address(key))?.proof;
        if (!proof || !timingSafeEqual(proof, proofDigest(supplied))) throw failure('INVALID_RELEASE_RECEIPT', 'Release receipt does not match its original connection and credential.');
      }
      const key = connectionKey(session);
      if (retired.has(key) || releaseLeases.has(key)) throw failure('STALE_CONNECTION', 'Use a fresh connection epoch.');
      const acknowledgedReleases = [];
      for (const receipt of receipts) {
        await retireNow(receipt);
        for (const existing of sessions.values()) if (connectionKey(existing) === connectionKey(receipt)) expire(existing, 'Browser confirmed release of this connection.');
        acknowledgedReleases.push(connectionKey(receipt));
      }
      const releaseTicket = randomUUID() + randomUUID();
      const lease = { key, origin: session.origin, credentialDigest: authentication.credentialDigest, ticketDigest: digest(releaseTicket) };
      await persistPrivate(releaseLeasesFile, [...releaseLeases.values(), lease]);
      releaseLeases.set(key, lease);
      for (const existing of sessions.values()) if (existing.instanceId === session.instanceId) expire(existing, 'Extension reconnected.');
      session.acknowledgedReleases = [...new Set(acknowledgedReleases)];
      sessions.set(session.sessionId, session); pairing?.connected(session.instanceId);
      return { releaseTicket, acknowledgedReleases: [...new Set(acknowledgedReleases)] };
    });
  }

  function expire(session, reason) {
    sessions.delete(session.sessionId);
    for (const [id, task] of pending) if (task.session === session) {
      clearTimeout(task.timer); task.reject(failure('DISCONNECTED', reason)); pending.delete(id);
    }
    session.waiter?.({ commands: [], disconnected: true }); session.waiter = null;
  }
  const live = session => Date.now() - session.lastSeen <= 25000;
  const sweep = setInterval(() => {
    for (const session of sessions.values()) if (!closing && !session.releaseError && !session.targetReleaseErrors?.size && !live(session)) expire(session, 'Extension heartbeat expired; reconnect and select again.');
  }, 5000);
  sweep.unref();

  function checkOrigin(req) {
    if (!loopback(req.socket.remoteAddress)) throw failure('UNTRUSTED_ADDRESS', 'Only loopback clients may connect.');
    const port = req.socket.localPort;
    if (req.headers.host !== `127.0.0.1:${port}`) throw failure('UNTRUSTED_HOST', 'Use 127.0.0.1 with the explicit listening port.');
    const origin = req.headers.origin;
    if (!/^chrome-extension:\/\/[a-p]{32}$/.test(origin || '')) throw failure('UNTRUSTED_ORIGIN', 'Only an explicitly authorized extension may connect.');
    return origin;
  }
  function authenticate(req, value) {
    const origin = checkOrigin(req);
    const supplied = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1] || '';
    const pair = pairing?.authenticate(origin, value.instanceId, supplied);
    if (pair) return {origin, pair, credentialDigest: digest(supplied)};
    const a = Buffer.from(supplied), b = Buffer.from(token);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw failure('UNAUTHORIZED', 'Invalid or revoked OpenCU pairing credential.');
    return {origin, credentialDigest: digest(supplied)};
  }
  function send(res, status, value, origin) {
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}) });
    res.end(JSON.stringify(value));
  }
  async function body(req) {
    if (!String(req.headers['content-type']).startsWith('application/json')) throw failure('INVALID_JSON', 'Content-Type must be application/json.');
    const chunks = []; let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > 20 * 1024 * 1024) throw failure('BODY_TOO_LARGE', 'Extension message exceeds 20 MiB.'); chunks.push(chunk); }
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw failure('INVALID_JSON', 'An object message is required.');
    return value;
  }
  async function persistEvents(session, events = []) {
    if (!Array.isArray(events) || events.length > 500) throw failure('INVALID_EVENTS', 'At most 500 download events per batch.');
    const acknowledged = [];
    for (const value of events) {
      if (typeof value.eventId !== 'string' || !Number.isInteger(value.download?.id)) throw failure('INVALID_EVENTS', 'Invalid download event.');
      const id = `${session.instanceId}/${value.download.id}`;
      const eventId = `${session.instanceId}/${value.eventId}`;
      // A failed write rejects its caller; later event retries must still run.
      persistence = persistence.catch(() => {}).then(async () => {
        if (closed) throw failure('CLOSED', 'Extension backend is closed.');
        if (sessions.get(session.sessionId) !== session) throw failure('STALE_CONNECTION', 'Reconnect explicitly from the extension options page.');
        if (eventIds.has(eventId)) {
          if (importErrors.has(id) && session.durableDownloadConsent && value.durableDownloadConsent === true) retainDownload(downloads.get(id));
          return;
        }
        const event = { eventId, at: value.at, type: value.type, download: { ...downloads.get(id), ...value.download, nativeId: value.download.id,
          id, durableDownloadConsent: session.durableDownloadConsent && value.durableDownloadConsent === true,
          ...(value.type === 'erased' ? { historyErased: true } : {}), browserInstanceId: session.browserInstanceId, instanceId: session.instanceId, attribution: 'browser-wide' } };
        const line = (needsSeparator ? '\n' : '') + JSON.stringify(event) + '\n';
        needsSeparator = true;
        await appendFile(eventsFile, line, { mode: 0o600 });
        needsSeparator = false;
        eventIds.add(eventId); downloads.set(id, event.download);
        retainDownload(event.download);
      });
      await persistence;
      acknowledged.push(value.eventId);
    }
    return acknowledged;
  }
  function sessionFor(value) {
    const identity = parseTarget(value);
    if (retired.has(targetId(identity))) throw failure('TARGET_CLOSED', 'This reviewed browser target has been retired.');
    const session = [...sessions.values()].find(s => s.instanceId === identity.instanceId && s.browserInstanceId === identity.browserInstanceId && s.epoch === identity.epoch);
    if (!session || !live(session)) throw failure('STALE_TARGET', 'Browser connection changed; listTargets() and select again.');
    return { session, identity };
  }
  function cancelControlRequests(session, error, scope) {
    for (const [id, task] of pending) {
      if (session && task.session !== session || ['release', 'releaseReviewed', 'disconnect'].includes(task.method)) continue;
      if (scope !== undefined && task.scope !== scope) continue;
      clearTimeout(task.timer); pending.delete(id);
      task.session.queue = task.session.queue.filter(command => command.id !== id);
      task.reject(error);
    }
  }
  const readOnlyRequest = (method, params) => ['listTargets','verify','observe','preview'].includes(method) ||
    method === 'act' && (['domSnapshot','getDOM','hitTest'].includes(params.action?.type) ||
      params.action?.type === 'locator' && ['count','innerText','textContent','allTextContents','isVisible','isEnabled','getAttribute','waitFor'].includes(params.action.method));
  function request(session, method, params = {}, timeout = requestTimeoutMs, monitoring = false) {
    if (closed || !sessions.has(session.sessionId) || !live(session)) return Promise.reject(failure('DISCONNECTED', 'Extension is disconnected.'));
    if (closing && !['release', 'releaseReviewed', 'disconnect'].includes(method)) return Promise.reject(failure('CLOSING', 'Extension backend is shutting down; retry close before using control.'));
    const scope = params.identity ? String(params.identity.tabId) : undefined;
    const blocked = session.releaseError ?? session.targetReleaseErrors?.get(scope);
    if (blocked && !['release', 'releaseReviewed', 'disconnect', 'recoverBrowser'].includes(method)) return Promise.reject(blocked);
    const id = randomUUID();
    return new Promise((resolveResult, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id); session.queue = session.queue.filter(c => c.id !== id);
        if (monitoring) { reject(failure('PRESENTATION_TIMEOUT', `${method} timed out; monitoring is unavailable.`)); return; }
        if (readOnlyRequest(method, params)) {
          reject(new ExtensionError(method === 'verify' ? 'VERIFICATION_UNAVAILABLE' : 'COMMAND_TIMEOUT',
            `Extension ${method} read timed out.`, {stage:method,inputDispatched:false}));
          return;
        }
        if (['release', 'releaseReviewed', 'disconnect'].includes(method)) {
          const error = new ExtensionError('RELEASE_FAILED', `${method} timed out; input release remains unconfirmed. Retry release or disconnect.`, { method });
          if (scope === undefined) session.releaseError = error;
          else (session.targetReleaseErrors ??= new Map()).set(scope,error);
          cancelControlRequests(session,error,scope);
          reject(error); return;
        }
        // An unknown action belongs to its target, not every tab on this bridge.
        // Do not replay it. A priority release cancels stalled read preflights in
        // the worker and keeps this target blocked until release is acknowledged.
        if (scope !== undefined) {
          const error = new ExtensionError('RELEASE_FAILED', `${method} timed out; this tab requires acknowledged input release.`, {method,tabId:params.identity.tabId});
          (session.targetReleaseErrors ??= new Map()).set(scope,error);
          cancelControlRequests(session,error,scope);
          void request(session,'release',{identity:params.identity}).catch(() => {});
        }
        // Unscoped reads have no input outcome to certify. The worker abandons
        // their read reply at the same deadline so its command lane can continue.
        reject(failure('COMMAND_TIMEOUT', `${method} timed out; action outcome may be unknown.`));
      }, timeout);
      pending.set(id, { session, method, scope, fullRelease: !params.identity, timer, resolve: resolveResult, reject });
      session.queue.push({ id, method, params, monitoring, epoch: session.epoch, deadline: Date.now() + timeout });
      session.waiter?.({ commands: session.queue.splice(0) }); session.waiter = null;
    });
  }

  async function controlRequest(session, method, params, signal) {
    signal?.throwIfAborted();
    if (readOnlyRequest(method,params)) return readOperation(() => request(session,method,params),signal);
    let interruption;
    const abort = () => { interruption ??= request(session, 'release', { identity: params.identity })
      .catch(error => ({ released: false, error: error.toJSON?.() ?? { message: error.message } })); };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      signal?.throwIfAborted();
      const result = await request(session, method, params);
      signal?.throwIfAborted();
      return result;
    } finally {
      signal?.removeEventListener('abort', abort);
      if (interruption) {
        const release = await interruption;
        if (release.released !== true) throw new ExtensionError('RELEASE_FAILED', 'Cancelled extension control was not acknowledged as released.', release);
      }
    }
  }

  async function route(req, res, routeName) {
    let origin;
    try {
      await ready; await pairing?.ready;
      if (closed) throw failure('CLOSED', 'Extension backend is closed.');
      if (req.method === 'OPTIONS') {
        origin = req.headers.origin;
        if (!loopback(req.socket.remoteAddress) || req.headers.host !== `127.0.0.1:${req.socket.localPort}` || !/^chrome-extension:\/\/[a-p]{32}$/.test(origin || '')) throw failure('UNTRUSTED_ORIGIN', 'Extension origin required.');
        res.writeHead(204, { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600', Vary: 'Origin' }); res.end(); return;
      }
      if (req.method !== 'POST') throw failure('INVALID_METHOD', 'Use POST.');
      origin = checkOrigin(req); const value = await body(req);
      if (closed) throw failure('CLOSED', 'Extension backend is closed.');
      if (pairing && ['discover', 'pair', 'decline'].includes(routeName)) {
        if (closing) throw failure('CLOSING', 'OpenCU is shutting down.');
        const aborter = new AbortController();
        res.once('close', () => aborter.abort());
        const result = routeName === 'discover' ? await pairing.discover(origin, value, aborter.signal)
          : routeName === 'pair' ? await pairing.allow(origin, value) : pairing.decline(origin, value);
        send(res, 200, result, origin); return;
      }
      const authentication = authenticate(req, value);
      if (routeName === 'forget') {
        if (!authentication.pair) throw failure('UNAUTHORIZED', 'A paired browser is required.');
        await backend.disconnect(value.instanceId);
        await pairing.forget(value.instanceId);
        send(res, 200, {forgotten: true}, origin); return;
      }
      if (routeName === 'connect') {
        if (closing) throw failure('CLOSING', 'Extension backend is shutting down; new connections are not accepted.');
        if (value.protocol !== PROTOCOL_VERSION || value.authorized !== true || value.debuggerConsent !== true) throw failure('CONSENT_REQUIRED', 'User connection and debugger consent are required.');
        for (const key of ['instanceId', 'browserInstanceId', 'epoch']) if (!/^[a-zA-Z0-9_-]{8,100}$/.test(value[key] || '')) throw failure('INVALID_IDENTITY', `Invalid ${key}.`);
        if (retired.has(connectionKey(value))) throw failure('STALE_CONNECTION', 'This connection epoch has retired; reconnect with a fresh epoch.');
        const session = { sessionId: randomUUID(), instanceId: value.instanceId, browserInstanceId: value.browserInstanceId,
          epoch: value.epoch, origin, credentialDigest: authentication.credentialDigest, durableDownloadConsent: value.durableDownloadConsent === true && (!authentication.pair || authentication.pair.durableDownloadConsent),
          label: String(value.label || 'Chrome / Edge').slice(0, 100), queue: [], lastSeen: Date.now() };
        const releases = await acceptConnection(session, value, authentication);
        send(res, 200, { protocol: PROTOCOL_VERSION, sessionId: session.sessionId, pollIntervalMs: 500, ...releases }, origin); return;
      }
      const session = sessions.get(value.sessionId);
      if (!session || !live(session) || session.origin !== origin || session.credentialDigest !== authentication.credentialDigest || session.epoch !== value.epoch || authentication.pair && session.instanceId !== value.instanceId) throw failure('STALE_CONNECTION', 'The connection epoch expired; reconnect and observe the browser again.');
      // A request bearing this new sessionId proves the connect reply arrived.
      // Repeated tickets are allowed only until their acknowledgement is delivered.
      if (session.acknowledgedReleases?.length) {
        const confirm = history.prepare('UPDATE retired SET proof=NULL WHERE id=?');
        history.exec('BEGIN');
        try {
          for (const key of session.acknowledgedReleases) confirm.run(address(key));
          history.exec('COMMIT');
          session.acknowledgedReleases = [];
        } catch (error) { history.exec('ROLLBACK'); throw error; }
      }
      session.lastSeen = Date.now();
      if (routeName === 'poll') {
        const ack = await persistEvents(session, value.events);
        send(res, 200, { commands: session.queue.splice(0), acknowledgedEvents: ack }, origin); return;
      }
      if (routeName === 'result') {
        const task = pending.get(value.id);
        if (!task || task.session !== session) { send(res, 200, { ignored: true }, origin); return; }
        pending.delete(value.id); clearTimeout(task.timer);
        const releasing = ['release', 'releaseReviewed', 'disconnect'].includes(task.method);
        let error = value.ok === true ? null : new ExtensionError(value.error?.code || 'EXTENSION_FAILURE', value.error?.message || 'Extension command failed.', value.error?.details);
        if (!error && releasing && !inputReleased(value.result)) error = new ExtensionError('RELEASE_FAILED', 'Browser input release was not acknowledged.', value.result);
        if (error) {
          const reviewDidNotDispatch = task.method === 'releaseReviewed' &&
            (error.code === 'UNSUPPORTED_OPERATION' || error.details?.releaseAttempted === false);
          if (releasing && !reviewDidNotDispatch) {
            if (task.fullRelease) session.releaseError = error;
            else (session.targetReleaseErrors ??= new Map()).set(task.scope,error);
            cancelControlRequests(session,error,task.scope);
          }
          task.reject(error);
        } else {
          if (releasing) {
            if (task.fullRelease) {delete session.releaseError;session.targetReleaseErrors?.clear();}
            else session.targetReleaseErrors?.delete(task.scope);
          }
          task.resolve(value.result);
        }
        send(res, 200, { accepted: true }, origin); return;
      }
      if (routeName === 'disconnect') {
        await persistEvents(session, value.events);
        if (inputReleased(value)) await retire(session);
        expire(session, 'User disconnected extension.'); send(res, 200, { disconnected: true }, origin); return;
      }
      throw failure('NOT_FOUND', 'Unknown extension protocol route.');
    } catch (error) {
      const status = ['UNAUTHORIZED'].includes(error.code) ? 401 : /UNTRUSTED|CONSENT/.test(error.code || '') ? 403 : error.code === 'STALE_CONNECTION' ? 409 : 400;
      send(res, status, { ok: false, error: { code: error.code || 'INVALID_REQUEST', message: error.message } }, origin);
    }
  }
  function handleRequest(req, res) {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (!pathname.startsWith(EXTENSION_PATH + '/')) return false;
    void route(req, res, pathname.slice(EXTENSION_PATH.length + 1)); return true;
  }
  const mounted = server && server.listenerCount('request') === 0;
  const listener = (req, res) => { if (!handleRequest(req, res)) send(res, 404, { error: { code: 'NOT_FOUND' } }); };
  if (mounted) server.on('request', listener);

  const backend = {
    kind: 'extension', name: 'Chrome / Edge extension', path: EXTENSION_PATH, handleRequest,
    routeIntegrationRequired: !!server && !mounted,
    // Private integration only: the caller must authenticate an explicit human
    // browser-closure confirmation. This method is never a protocol route.
    async confirmClosedTargets(targets) {
      await ready;
      if (!Array.isArray(targets) || !targets.length || targets.length > 500) throw failure('INVALID_ARGUMENT', 'Choose specific unresolved browser targets.');
      const identities = targets.map(target => ({ identity: parseTarget(target), id: targetId(parseTarget(target)) }));
      return retirementWork(async () => {
        if (closed || closing) throw failure('CLOSING', 'Extension backend is shutting down.');
        for (const {identity} of identities) if ([...sessions.values()].some(session => live(session) && session.instanceId === identity.instanceId && session.browserInstanceId === identity.browserInstanceId)) throw failure('BROWSER_STILL_CONNECTED', 'This browser instance is connected; disconnect and release it normally.');
        // A settings confirmation covers the reviewed documents only. Protocol
        // release tickets still cover an entire authenticated connection epoch.
        const ids = identities.map(value => value.id);
        for (const id of ids) rememberRetired(id);
        return { released: true, retiredTargetIds: [...new Set(identities.map(value => value.id))], confirmation: 'human-confirmed-browser-closed' };
      });
    },
    connections() {
      return [...sessions.values()].filter(live).map(({ instanceId, browserInstanceId, epoch, label, lastSeen, origin }) => ({
        instanceId, browserInstanceId, epoch, label, lastSeen, extensionId: new URL(origin).hostname,
      }));
    },
    async recoverBrowser(browserId) {
      const session = [...sessions.values()].find(value => browserId === 'extension:' + value.instanceId);
      if (!session) throw failure('DISCONNECTED', 'The browser connection is no longer available.');
      const result = await request(session, 'recoverBrowser');
      if (result?.ready !== true || !Array.isArray(result.isolatedTabs) ||
        result.isolatedTabs.some(item => !Number.isInteger(item.tabId) || !item.error))
        throw failure('RELEASE_FAILED', 'Browser recovery did not identify its remaining input responsibilities.');
      delete session.releaseError;
      session.targetReleaseErrors = new Map(result.isolatedTabs.map(item => [String(item.tabId),
        new ExtensionError('RELEASE_FAILED', 'This tab still has unconfirmed input release.', item)]));
      return {...result,connection:{instanceId:session.instanceId,browserInstanceId:session.browserInstanceId,epoch:session.epoch}};
    },
    async openSettings(instanceId, section) {
      const session = [...sessions.values()].find(session => session.instanceId === instanceId);
      if (!session) throw failure('DISCONNECTED', 'The selected browser profile is no longer connected.');
      if (!['passwordManager', 'contactInfo', 'extensions', 'connection'].includes(section)) throw failure('INVALID_ARGUMENT', 'Unknown browser settings section.');
      return request(session, 'openSettings', { section });
    },
    async disconnect(instanceId) {
      const session = [...sessions.values()].find(session => session.instanceId === instanceId);
      if (!session) return { disconnected: true };
      if (!session.disconnectReleased) { await request(session, 'disconnect'); session.disconnectReleased = true; }
      await retire(session);
      expire(session, 'User disconnected this browser profile.');
      return { disconnected: true };
    },
    async forget(instanceId) {
      await this.disconnect(instanceId);
      await pairing?.forget(instanceId);
      return {forgotten: true};
    },
    async listTargets() {
      await ready;
      const inventories = await Promise.all([...sessions.values()].filter(live).map(async session => {
        const tabs = await request(session, 'listTargets');
        return tabs.map(tab => ({ ...tab, kind: 'tab', backend: 'extension', browserId: `extension:${session.instanceId}`,
          id: targetId({ ...session, ...tab }), identity: { instanceId: session.instanceId, browserInstanceId: session.browserInstanceId,
            epoch: session.epoch, tabId: tab.tabId, documentId: tab.documentId } }));
      }));
      return inventories.flat();
    },
    async select(target, {signal} = {}) {
      signal?.throwIfAborted();
      if (typeof target === 'object' && !target.id && !target.targetId) {
        const targets = await readOperation(() => this.listTargets(), signal);
        const matches = targets.filter(value => ['url', 'title', 'browserId', 'kind'].every(key => target[key] === undefined || target[key] === value[key]));
        if (matches.length !== 1) throw failure(matches.length ? 'AMBIGUOUS_TARGET' : 'TARGET_NOT_FOUND', 'Reference must match one extension tab.');
        target = { ...matches[0], expected: target.expected };
      }
      const { session, identity } = sessionFor(target);
      const result = await controlRequest(session, 'select', { identity, expected: typeof target === 'object' ? { url: target.url, title: target.title, ...target.expected } : undefined }, signal);
      return { ...(typeof target === 'object' ? target : {}), ...result, id: targetId(identity), kind: 'tab', backend: 'extension',
        browserId: `extension:${session.instanceId}`, identity };
    },
    async focus(target, {signal} = {}) {
      const { session, identity } = sessionFor(target);
      return controlRequest(session, 'focus', { identity }, signal);
    },
    async verify(target, options = {}) {
      try {
        const { session, identity } = sessionFor(target);
        const current = await readOperation(() => request(session, 'verify', { identity }, requestTimeoutMs, options.monitoring === true), options.signal);
        if (current?.verified !== true || !current.identity) return {valid:false,
          error:{code:'VERIFICATION_UNAVAILABLE',message:'Extension returned no document verification receipt'}};
        if (targetId(current.identity) !== targetId(identity) || current.documentId !== undefined && current.documentId !== identity.documentId)
          return {valid:false,reason:'Extension verified a different document occurrence'};
        return { valid: true, target: { ...(typeof target === 'object' ? target : {}), id: targetId(identity), identity,
          kind: 'tab', backend: 'extension', browserId: `extension:${session.instanceId}`, url: current.url, title: current.title } };
      } catch (error) { return { valid: false, reason: error.message, error: error.toJSON?.() ?? {code:error.code ?? 'EXTENSION_VERIFY_FAILED',message:error.message,details:error.details} }; }
    },
    async preview(target) {
      const { session, identity } = sessionFor(target);
      return request(session, 'preview', { identity }, requestTimeoutMs, true);
    },
    async observe(target, options = {}) {
      const {signal, captureImage, ...payload} = options;
      if (signal?.aborted) throw failure('CONTROL_STOPPED', 'Control has been stopped.');
      const { session, identity } = sessionFor(target);
      if (options.fullPage) throw failure('UNSUPPORTED_OPERATION', 'Extension screenshots are viewport-only.');
      const result = await request(session, 'observe', { identity, options: { ...payload, screenshot: options.format === 'ax' ? false : options.screenshot } });
      if (signal?.aborted) throw failure('CONTROL_STOPPED', 'Control has been stopped.');
      result.observationId ??= randomUUID();
      result.coordinateSpace = 'screenshot-pixels';
      if (options.format !== 'screenshot' && (result.ax?.source !== 'chromium-accessibility-tree' || !Array.isArray(result.ax.nodes))) throw failure('INVALID_OBSERVATION', 'The extension did not return a Chromium accessibility tree; reload the matching extension package.');
      if (result.screenshot) {
        const screenshot = result.screenshot, bytes = Buffer.from(screenshot.data, 'base64');
        if (typeof captureImage === 'function' && bytes.length <= 32 * 1024 * 1024) screenshot.captureId = await captureImage(bytes);
        else {
          const directory = join(dir, 'observations'); await mkdir(directory, { recursive: true, mode: 0o700 });
          const path = join(directory, screenshot.id + '.png'); await writeFile(path, bytes, { mode: 0o600 });
          screenshot.path = path;
        }
        screenshot.mediaType = screenshot.mimeType;
        screenshot.base64 = screenshot.data;
        screenshot.viewport = { width: screenshot.bounds.width, height: screenshot.bounds.height };
        if (!options.includeBase64) { delete screenshot.data; delete screenshot.base64; }
      }
      if (signal?.aborted) throw failure('CONTROL_STOPPED', 'Control has been stopped.');
      return result;
    },
    async act(target, action) {
      if (action.signal?.aborted) throw failure('CONTROL_STOPPED', 'Control has been stopped.');
      const { session, identity } = sessionFor(target);
      let normalized;
      try {
        normalized = normalizeAction(action); delete normalized.signal;
        if (normalized.type === 'upload') {
          normalized.files = await uploadFiles(normalized.files,{check:() => action.signal?.throwIfAborted()});
          action.signal?.throwIfAborted();
        }
      } catch (error) { error.details = {...error.details, inputDispatched: false}; throw error; }
      const result = await controlRequest(session, 'act', { identity, action: normalized }, action.signal);
      if (result.closed) result.closedTargetId = typeof target === 'string' ? target : target.id;
      return result;
    },
    async newTab(browserId, url = 'https://example.com/', {signal} = {}) {
      const session = [...sessions.values()].find(s => browserId === `extension:${s.instanceId}` || browserId === s.instanceId);
      if (!session) throw failure('DISCONNECTED', 'Select a connected extension browser.');
      signal?.throwIfAborted();
      let target, interruption;
      const abort = () => { interruption ??= request(session, 'release').catch(error => ({released: false, error: error.message})); };
      signal?.addEventListener('abort', abort, {once: true});
      try {
        signal?.throwIfAborted();
        const tab = await request(session, 'newTab', {url});
        const identity = {instanceId: session.instanceId, browserInstanceId: session.browserInstanceId, epoch: session.epoch,
          tabId: tab.tabId, documentId: tab.documentId};
        target = {...tab, id: targetId(identity), identity, browserId: 'extension:' + session.instanceId, kind: 'tab', backend: 'extension'};
        if (signal?.aborted) throw new ExtensionError('CONTROL_STOPPED', 'A tab was created before cancellation; discover before retrying.', {created: true, target});
        return target;
      } finally {
        signal?.removeEventListener('abort', abort);
        if (interruption && (await interruption).released !== true) throw new ExtensionError('RELEASE_FAILED', 'Cancelled tab creation input release was not acknowledged.',
          {created: !!target, ...(target ? {target} : {})});
      }
    },
    async release(target, {reviewed = false} = {}) {
      if (target && !target.targets) {
        await ready;
        const identity = parseTarget(target);
        if (retired.has(targetId(identity)) || retired.has(connectionKey(identity))) return { released: true, retired: true };
        const { session } = sessionFor(target);
        return request(session, reviewed ? 'releaseReviewed' : 'release', { identity });
      }
      const failures = [];
      for (const session of sessions.values()) {
        try { await request(session, 'release', {}); } catch (error) { failures.push({...error.toJSON?.() ?? {message:error.message},
          browserId:'extension:'+session.instanceId,connection:{instanceId:session.instanceId,browserInstanceId:session.browserInstanceId,epoch:session.epoch}}); }
      }
      return { released: failures.length === 0, failures };
    },
    async listDownloads() { await ready; return [...downloads.values()]; },
    async deliveries({ id } = {}) {
      await ready;
      const store = await deliveryStore, retained = await store.list({ id, sourceId: id }), records = [];
      const bySource = new Map();
      for (const record of retained) if (!bySource.has(record.sourceId)) bySource.set(record.sourceId, record);
      const candidates = id === undefined ? downloads.values() : new Set([downloads.get(id), ...retained.map(row => downloads.get(row.sourceId))]);
      for (const download of candidates) {
        if (!download) continue;
        const existing = bySource.get(download.id);
        if (existing) {
          if (id === undefined || existing.id === id) records.push(existing);
          continue;
        }
        const error = importErrors.get(download.id);
        records.push({ ...download, status: importing.has(download.id) || download.state === 'in_progress' ? 'pending' : error ? 'unavailable' : 'metadata-only', ...(error ? { error } : {}) });
      }
      return records;
    },
    getDiagnostics() { return { connectedBrowsers: backend.connections().length, offlineReleaseErrors: [...sessions.values()].filter(s =>
      !live(s) && (s.releaseError || s.targetReleaseErrors?.size)).map(s => ({
        instanceId:s.instanceId, epoch:s.epoch, error:s.releaseError?.message, targets:[...(s.targetReleaseErrors?.keys() ?? [])]
      })), pendingCommands: pending.size, routeIntegrationRequired: !!server && !mounted }; },
    close() {
      if (closed) return Promise.resolve();
      if (closeWork) return closeWork;
      closing = true;
      cancelControlRequests(null, failure('CLOSING', 'Extension backend is shutting down.'));
      closeWork = (async () => {
        await ready;
        const errors = [];
        for (const session of [...sessions.values()]) {
          try {
            await request(session, 'release', {}, 5000);
            await retire(session);
            expire(session, 'OpenCU closed.');
          } catch (error) { errors.push(error.toJSON?.() ?? { message: error.message }); }
        }
        await persistence; await retirements; await Promise.allSettled([...importing.values()]); await (await deliveryStore).flush();
        if (errors.length) throw new ExtensionError('RELEASE_FAILED', 'Some extension targets could not acknowledge release.', { errors });
        closed = true; history.close(); clearInterval(sweep); if (mounted) server.off('request', listener);
      })().finally(() => { closeWork = undefined; });
      return closeWork;
    },
  };
  return backend;
}
