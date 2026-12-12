import { createHash } from 'node:crypto';
import { plainReasoning, replayInput, storedReplayMode } from './replay.mjs';
import { ContinuationHealth, FirstOutputTimeout, boundedErrorBody, errorDetails, isEventStream, outputEvent, sendAttempt, sseEvents } from './recovery.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const canonical = value => JSON.stringify(sort(value));
function sort(value) {
  if (Array.isArray(value)) return value.map(sort);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, sort(value[k])]));
  return value;
}
const isText = block => block.type === 'input_text' || block.type === 'output_text' || block.type === 'text';
const messageKey = key => ['role', 'content', 'type', 'status', 'id'].includes(key);
function frame(item) {
  // Plain text dominates long histories. A tuple keeps this common case
  // disjoint from structured items, without recursively sorting every key.
  if (typeof item.role === 'string' && item.role && (item.type == null || item.type === 'message')
      && Object.keys(item).every(messageKey)) {
    const value = item.content;
    if (typeof value === 'string') return JSON.stringify([item.role, value]);
    if (value.length === 1 && isText(value[0]) && typeof value[0].text === 'string' && Object.keys(value[0]).length === 2)
      return JSON.stringify([item.role, value[0].text]);
  }
  const { id, status, ...rest } = item;
  if (item.role) {
    if (rest.type === 'message') delete rest.type;
    rest.content = typeof rest.content === 'string' ? [{ type: 'text', text: rest.content }]
      : rest.content.map(block => isText(block) ? { ...block, type: 'text' } : block);
  } else if (item.type === 'function_call' && typeof rest.arguments === 'string') {
    try { rest.arguments = JSON.parse(rest.arguments); } catch { /* Keep opaque arguments intact. */ }
  }
  return canonical(rest);
}
// One digest per confirmed boundary, independent of the size of its
// history. JSON escapes embedded newlines, so each item has a unique frame.
function extend(hash, items, from = 0, to = items.length) {
  for (let i = from; i < to; i++) hash.update(frame(items[i]) + '\n');
  return hash;
}
function historyPrefix(chains, chainKey, items) {
  const lengths = new Set();
  for (const row of chains.values()) {
    if (row.chainKey === chainKey && row.length < items.length) lengths.add(row.length);
  }
  let offset = 0, prior;
  const hash = createHash('sha256');
  for (const length of [...lengths].sort((a, b) => a - b)) {
    extend(hash, items, offset, length);
    const candidate = chains.get(chainKey + ':' + hash.copy().digest('hex'));
    if (candidate?.length === length) prior = candidate;
    offset = length;
  }
  return { hash: extend(hash, items, offset), prior };
}
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const blocks = value => Array.isArray(value) && value.every(block => record(block) && typeof block.type === 'string');
function usable(item) {
  if (!record(item)) return false;
  if (item.role) return typeof item.content === 'string' || blocks(item.content);
  if (item.type === 'reasoning') return (item.content == null || blocks(item.content)) && (item.summary == null || blocks(item.summary));
  return typeof item.type === 'string';
}
const textInput = text => [{ role: 'user', content: [{ type: 'input_text', text }] }];
function inputKinds(input) {
  const kinds = new Set();
  const visit = value => {
    if (Array.isArray(value)) { for (const item of value) visit(item); return; }
    if (!value || typeof value !== 'object') return;
    if (['input_image', 'input_file', 'input_audio', 'audio'].includes(value.type)) kinds.add(value.type);
    if (Array.isArray(value.content)) visit(value.content);
    if (Array.isArray(value.output)) visit(value.output);
  };
  visit(input); return [...kinds].sort();
}
function policy(url) {
  const host = new URL(url).hostname;
  const bailian = host === 'cn-beijing.maas.qianwenaiapi.com' || host.endsWith('.maas.aliyuncs.com');
  return { bailian, cmd: host === 'api.commandcode.ai', chainTtl: bailian ? 6 * 86400000 : 6 * 3600000 };
}
function identityHeaders(headers) {
  return [...headers].filter(([name]) => !/^(accept|accept-encoding|content-type|content-length|user-agent|connection|host|date|traceparent|tracestate|x-request-id|http-referer|x-title)$/.test(name) && !name.startsWith('x-stainless-')).sort(([a], [b]) => a.localeCompare(b));
}
function privateOnly(headers) {
  return ['x-cmd-zdr', 'x-zdr', 'x-zero-data-retention'].some(k => /^(1|true|enabled?)$/i.test(headers.get(k) ?? ''));
}
function rejection(status, error) {
  if (status >= 500 && status < 600) return 'server-error';
  if (![400, 404, 409, 422].includes(status)) return null;
  const e = error?.error ?? error ?? {};
  const text = [e.code, e.type, e.param, e.message, e.detail, error?.detail].filter(x => typeof x === 'string').join(' ').toLowerCase().replace(/[_-]+/g, ' ');
  const previous = /\b(?:previous response|response ?id)\b/.test(text);
  if ((previous || /\bstore\b/.test(text))
      && /(unsupported|not supported|unrecognized|unknown parameter|not allowed|not permitted|not implemented|does not support|must be (?:set to )?false|only false)/.test(text)) return 'unsupported';
  if (previous
      && /(not found|invalid|expired|does not exist|no longer|deleted|missing)/.test(text)) return 'invalid-id';
  return null;
}
export async function createResponsesAuto({ fetchImpl = fetch, now = Date.now,
  capabilityTtlMs = 86400000, recovery = {} } = {}) {
  const capabilities = new Map(), chains = new Map(), replayChecks = new Map();
  const health = new ContinuationHealth({ ...recovery, now });
  const stats = { requests: 0, full: 0, continued: 0, fallbacks: 0, probeRequests: 0, storageReads: 0, last: null };
  let closed = false;
  const prune = (map, limit) => {
    const time = now();
    for (const [key, entry] of map) if (entry.expiresAt <= time) map.delete(key);
    while (map.size > limit) map.delete(map.keys().next().value);
  };
  const inspect = () => ({ version: 1, mode: 'passive-no-probes', pid: process.pid, ...stats,
    capabilities: [...capabilities.values()].map(({ provider, model, state, reason, checkedAt, expiresAt, replayMode }) =>
      ({ provider, model, state, reason, checkedAt, expiresAt, replayMode })),
    activeChains: chains.size, continuationHealth: health.inspect(), updatedAt: new Date(now()).toISOString() });
  const persist = () => {
    prune(capabilities, 512); prune(chains, 256);
  };
  const capability = (scope, meta, state, reason, ttl = capabilityTtlMs) => {
    capabilities.set(scope, { ...capabilities.get(scope), provider: meta.provider, model: meta.model, state, reason,
      checkedAt: now(), expiresAt: now() + ttl }); persist();
  };
  async function resolveReplay(key, meta, request, sample, baseFetch) {
    const checked = capabilities.get(key);
    if (checked?.replayMode) return checked.replayMode;
    if (!sample || checked?.replayCheckedAt > now() - 60000) return null;
    if (replayChecks.has(key)) return replayChecks.get(key);
    const pending = (async () => {
      stats.storageReads++;
      const mode = await storedReplayMode(request, sample, baseFetch);
      if (!closed) {
        if (!capabilities.has(key)) capability(key, meta, 'unconfirmed', 'storage-readback');
        Object.assign(capabilities.get(key), { replayCheckedAt: now(), ...(mode ? { replayMode: mode } : {}) });
      }
      return mode;
    })();
    replayChecks.set(key, pending);
    try { return await pending; } finally { if (replayChecks.get(key) === pending) replayChecks.delete(key); }
  }
  function observe(response, commit, finish, onPartial, onOutput) {
    const headers = new Headers(response.headers); headers.delete('content-length');
    const reader = response.body?.getReader();
    if (!reader) { onPartial('empty-response'); finish(); return response; }
    const sse = isEventStream(headers);
    let buffer = '', complete = false, cancelled = false, finished = false, observationEnded = false;
    const partial = reason => { if (!observationEnded) onPartial(reason); observationEnded = true; };
    const partialReason = value => value?.status === 'incomplete' && value.incomplete_details?.reason === 'max_output_tokens'
      ? 'output-limit' : 'incomplete-response';
    const decoder = new TextDecoder(), events = sseEvents();
    const end = () => { if (!finished) { finished = true; finish(); } };
    const stream = new ReadableStream({
      async pull(controller) {
        try {
          const { value, done } = await reader.read();
          if (cancelled) return;
          if (observationEnded) {
            if (done) { end(); controller.close(); } else controller.enqueue(value);
            return;
          }
          const text = decoder.decode(value, { stream: !done });
          if (sse) {
            for (const event of events.push(text, done)) {
              if (outputEvent(event)) onOutput();
              if (event.type === 'response.completed' && event.response?.status === 'completed') {
                await commit(event.response);
                complete = observationEnded = true;
              } else if (['response.completed', 'response.failed', 'response.incomplete', 'error', 'sse.done'].includes(event.type)) {
                partial(event.type === 'response.incomplete' ? partialReason(event.response) : event.type);
              }
              // A trailer in this very chunk has no more authority than one
              // arriving in the next chunk. Keep forwarding the original bytes.
              if (observationEnded) { events.reset(); break; }
            }
          } else buffer += text;
          if (done) {
            if (!sse) { try { const output = JSON.parse(buffer); onOutput(); await commit(output); complete = output?.status === 'completed'; if (!complete) partial(partialReason(output)); } catch {} }
            if (!complete) partial('incomplete-response'); end(); controller.close(); return;
          }
          if (buffer.length + events.size > 16 * 1024 * 1024) { partial('response-too-large'); buffer = ''; events.reset(); }
          controller.enqueue(value);
        } catch (error) { if (cancelled) return; if (!complete) partial('stream-error'); end(); controller.error(error); }
      },
      async cancel(reason) { cancelled = true; if (!complete) partial(); end(); await reader.cancel(reason); },
    });
    return new Response(stream, { status: response.status, statusText: response.statusText, headers });
  }
  function fetchFor(meta, baseFetch = fetchImpl) {
    return async (input, init) => {
      if (closed) return baseFetch(input, init);
      const endpoint = URL.parse(input instanceof Request ? input.url : input);
      if (!endpoint || !endpoint.pathname.endsWith('/responses')) return baseFetch(input, init);
      // Codex subscription requests require store:false. Keep them out of the
      // storage negotiation for public and compatible Responses API routes.
      const codexSubscription = endpoint.pathname === '/backend-api/codex/responses'
        && ['chatgpt.com', 'chat.openai.com'].includes(endpoint.hostname);
      if (codexSubscription) return baseFetch(input, init);
      const request = new Request(input, init), url = request.url;
      const headers = request.headers;
      if (request.method !== 'POST' || privateOnly(headers)) return baseFetch(request);
      let body, originalText;
      try {
        // Reuse an ordinary string payload. Reading a stream still requires
        // a clone since any unsupported input must be forwarded untouched.
        const text = init && Object.getOwnPropertyDescriptor(init, 'body')?.value;
        originalText = typeof text === 'string' && text.isWellFormed() ? text : await request.clone().text();
        body = JSON.parse(originalText);
      } catch { return baseFetch(request); }
      if (!body || meta.storageForbidden || (body.store === false && meta.piResponsesURL !== url) || body.model !== meta.model || body.previous_response_id || body.conversation || body.background) return baseFetch(request);
      const session = meta.sessionId ?? body.prompt_cache_key;
      if (typeof session !== 'string' || !session.length) return baseFetch(request);
      const originalBody = body;
      body = { ...body };
      if (typeof body.input === 'string') body.input = textInput(body.input);
      if (!Array.isArray(body.input) || body.input.length > 8192 || !body.input.every(usable)
          || body.tools != null && !blocks(body.tools)) return baseFetch(request);
      const scope = sha(canonical({ url, provider: meta.provider, model: body.model, headers: identityHeaders(headers) }));
      const { input: allInput, stream: _stream, store: _store, prompt_cache_key: _key, ...parameters } = body;
      // Gate only the request shape that was explicitly rejected. Text-only
      // helpers and image histories can reach different storage implementations.
      const capabilityKey = sha(canonical({ scope, parameters, kinds: inputKinds(allInput) }));
      const checked = capabilities.get(capabilityKey);
      const disabled = checked?.expiresAt > now() && checked.state === 'unsupported';
      const route = health.route(capabilityKey, meta);
      stats.requests++;
      let replayMode = await resolveReplay(capabilityKey, meta, request, meta.replayHistory?.sample, baseFetch);
      const effectiveInput = replayInput(allInput, meta.replayHistory, replayMode);
      const effectiveBody = effectiveInput === allInput ? originalBody : { ...originalBody, input: effectiveInput };
      if (disabled) {
        stats.full++;
        const fullHeaders = new Headers(headers); fullHeaders.delete('content-length');
        const response = effectiveBody === originalBody ? await baseFetch(request)
          : await baseFetch(new Request(request, { headers: fullHeaders, body: JSON.stringify(effectiveBody) }));
        stats.last = { provider: meta.provider, model: meta.model, mode: 'full', reason: checked.reason,
          inputItems: body.input.length, inputBytes: Buffer.byteLength(originalText) };
        persist(); return response;
      }
      const vendor = policy(url);
      const chainKey = sha(canonical({ scope, session, parameters }));
      persist();
      const initialMode = replayMode;
      const { hash, prior } = historyPrefix(chains, chainKey, effectiveInput);
      const lease = prior ? health.enter(route) : null;
      const useId = Boolean(prior && lease);
      const releaseLease = () => health.release(lease);
      if (lease) request.signal.addEventListener('abort', releaseLease, { once: true });
      // Response IDs name immutable history, not single-use tokens. Retain the
      // confirmed parent across failed attempts and concurrent continuations.
      // Only a definitive provider rejection invalidates that parent.
      const wire = { ...body, input: effectiveInput, store: true,
        ...(useId ? { input: effectiveInput.slice(prior.length), previous_response_id: prior.id } : {}) };
      if (vendor.cmd) delete wire.prompt_cache_key;
      const h = new Headers(headers); h.delete('content-length');
      if (vendor.bailian) h.set('x-dashscope-session-cache', 'enable');
      const wireText = JSON.stringify(wire);
      const row = { provider: meta.provider, model: meta.model, mode: useId ? 'continued' : prior ? 'cooldown-full' : 'stored-full',
        inputItems: allInput.length, sentItems: wire.input.length, inputBytes: Buffer.byteLength(originalText),
        sentBytes: Buffer.byteLength(wireText), fallback: null, attempts: [] };
      let eligible = true, fallback = false;
      let cancelAttempt, attempt;
      const markOutput = () => { if (attempt && attempt.firstOutputMs == null) attempt.firstOutputMs = performance.now() - attempt.startedAt; };
      const endAttempt = () => { if (attempt && attempt.durationMs == null) attempt.durationMs = performance.now() - attempt.startedAt; };
      const finish = () => {
        endAttempt(); health.release(lease); request.signal.removeEventListener('abort', releaseLease);
        stats.last = row; persist();
      };
      const staleContinuation = () => useId && !fallback && lease.epoch !== route.epoch;
      const commit = async output => {
        if (closed || !eligible || staleContinuation() || request.signal.aborted || row.committed
            || output?.status !== 'completed') return;
        if (body.stream === true && useId && !fallback && lease.epoch === route.epoch) health.sample(route, attempt?.firstOutputMs);
        if (!fallback) health.success(lease);
        if (typeof output.id !== 'string' || !output.id || output.id.length > 262144 || output.store !== true || !Array.isArray(output.output) || !output.output.every(usable)) {
          // One unstored response cannot establish a chain, but it does not
          // reject storage for later requests or invalidate other chains.
          capability(capabilityKey, meta, 'unconfirmed', 'normal-response-not-stored'); return;
        }
        const reasoningIds = output.output.filter(plainReasoning).map(item => item.id).filter(id => typeof id === 'string');
        if (reasoningIds.length && output.output.some(item => item.type !== 'reasoning'))
          replayMode = await resolveReplay(capabilityKey, meta, request, { id: output.id, reasoningIds }, baseFetch);
        if (closed || !eligible || staleContinuation() || request.signal.aborted || row.committed) return;
        const replayedOutput = replayMode === 'omit-plain' ? output.output.filter(item => !plainReasoning(item)) : output.output;
        const inputs = initialMode === replayMode ? effectiveInput : replayInput(allInput, meta.replayHistory, replayMode);
        const start = inputs === effectiveInput ? hash : extend(createHash('sha256'), inputs);
        const candidateKey = chainKey + ':' + extend(start, replayedOutput).digest('hex');
        chains.delete(candidateKey);
        chains.set(candidateKey, { chainKey, id: output.id, length: inputs.length + replayedOutput.length, expiresAt: now() + vendor.chainTtl });
        capability(capabilityKey, meta, useId && !fallback ? 'supported' : 'stored', useId && !fallback ? 'normal-continuation-accepted' : 'normal-response-storage-confirmed');
        row.committed = true; persist();
      };
      const replaySafe = !body.tools?.some(tool => tool.type !== 'function');
      const send = async (text, outgoingHeaders) => {
        attempt = { mode: fallback ? 'full-fallback' : useId ? 'continued' : 'full', startedAt: performance.now(), firstOutputMs: null };
        row.attempts.push(attempt);
        try {
          const result = await sendAttempt(baseFetch, request, text, outgoingHeaders,
            useId && replaySafe && body.stream === true
              ? Math.max(fallback ? health.defaultWaitMs : 0, health.budget(route)) : null, markOutput);
          cancelAttempt = result.cancel;
          attempt.status = result.response.status;
          return result.response;
        } catch (error) { attempt.error = error.name; endAttempt(); throw error; }
      };
      try {
        let response, why;
        try { response = await send(wireText, h); }
        catch (error) {
          if (error instanceof FirstOutputTimeout && useId && !request.signal.aborted) why = 'first-output-timeout';
          else throw error;
        }
        if (response && !response.ok) why = rejection(response.status, await errorDetails(response));
        const temporary = why === 'server-error' || why === 'first-output-timeout';
        if (temporary && useId && !request.signal.aborted) health.fail(lease);
        if (why && (useId || why === 'unsupported') && !request.signal.aborted
            && (replaySafe || !['server-error', 'first-output-timeout'].includes(why))) {
            // An upstream failure does not invalidate an immutable parent or
            // establish that storage is unsupported. Temporarily avoid this path.
            if (!temporary && useId) for (const [key, candidate] of chains)
              if (candidate.chainKey === chainKey && candidate.id === prior.id) chains.delete(key);
            cancelAttempt?.(); endAttempt();
            fallback = true; row.fallback = why; row.mode = 'full-fallback'; stats.fallbacks++;
            const payload = { ...effectiveBody, store: why !== 'unsupported' };
            delete payload.previous_response_id;
            eligible = why !== 'unsupported';
            // A stale ID only invalidates this chain. Cache a negative
            // capability solely when the provider explicitly rejects state.
            if (!temporary) capability(capabilityKey, meta, why === 'unsupported' ? 'unsupported' : 'unconfirmed',
              why === 'unsupported' ? 'provider-rejected-state' : 'provider-rejected-id');
            if (eligible && vendor.cmd) delete payload.prompt_cache_key;
            const fallbackText = JSON.stringify(payload);
            row.sentItems = effectiveInput.length; row.sentBytes = Buffer.byteLength(fallbackText);
            const retryHeaders = eligible ? h : new Headers(headers); retryHeaders.delete('content-length');
            response = await send(fallbackText, retryHeaders);
        }
        row.status = response.status;
        if (useId && !fallback && response.ok) stats.continued++; else stats.full++;
        if (!response.ok) {
          eligible = false; finish();
          return useId ? boundedErrorBody(response, cancelAttempt, recovery.errorBodyWaitMs) : response;
        }
        return observe(response, commit, finish, reason => {
          eligible = false;
          if (reason && !['output-limit', 'response-too-large'].includes(reason) && useId && !fallback && !request.signal.aborted) {
            health.fail(lease); row.error = reason;
          }
        }, markOutput);
      } catch (error) {
        eligible = false; row.error = request.signal.aborted ? 'cancelled' : 'network';
        if (useId && !fallback && !request.signal.aborted) health.fail(lease);
        finish(); throw error;
      }
    };
  }
  persist();
  return { fetchFor, inspect,
    async flush() {},
    async close() {
      closed = true; capabilities.clear(); chains.clear(); replayChecks.clear(); health.routes.clear();
    },
  };
}
