import {createStorage} from './storage.mjs';
import {createBrowserBackend} from '../browser/backend.mjs';
import {
  PROTOCOL_VERSION, assertBackend, assertTarget, changedViewError, checkExpected, errorJSON, fail, verificationFailure, inputReleased,
  json, readOperation, recoverableActionError, referenceMatches, sameIdentity,
} from '../protocol.mjs';

/** All public methods resolve to {ok:true,...} or {ok:false,error,state}. */
export async function createController({dataDir, browser, native} = {}) {
  const storage = await createStorage(dataDir);
  const backends = new Map();
  let saved;
  try {
    saved = await storage.read('controller.json', null);
    if (saved && saved.version !== PROTOCOL_VERSION) fail('STATE_VERSION', 'Unsupported controller state version');
    if (browser !== false) {
      const backend = typeof browser?.listTargets === 'function'
        ? browser : await createBrowserBackend({...browser, dataDir: storage.directory});
      assertBackend(backend, 'browser');
      backends.set('browser', backend);
    }
    if (native) { assertBackend(native, 'native'); backends.set('native', native); }
  } catch (error) { await storage.close(); throw error; }

  const cleanShutdown = saved?.closed === true && saved.releasePending === false && !saved.releaseErrors?.length;
  const selected = new Map((saved?.targets ?? []).map(target => [target.id, {...target, verified: false, cold: true,
    releaseAcknowledged: cleanShutdown || target.releaseAcknowledged === true}]));
  const userActivity = new Map();
  const observedActivity = new Map();
  const previews = new Map();
  let explicitlyStopped = saved?.closed !== true && (saved?.explicitlyStopped === true || saved?.mode === 'stopped');
  let stopInfo = saved?.stopInfo ?? null;
  let mode = explicitlyStopped ? 'stopped' : saved ? 'recovery_required' : 'active';
  let activeTargetId = saved?.activeTargetId ?? null;
  let releasePending = saved?.releasePending ?? false;
  let releaseErrors = saved?.releaseErrors ?? [];
  // Successful scoped recovery permits verified targets while old browser
  // occurrences stay quarantined. Never restore this authority cold.
  let recoveryIsolated = false;
  let closed = false;
  let closing;
  const closedBackends = new Set();
  let epoch = 0;
  let aborter = new AbortController();
  const recoveryOperations = new Set();
  let tail = Promise.resolve();
  const persistenceFailures = new WeakSet();

  function snapshot() {
    const active = selected.get(activeTargetId);
    const allowed = !closed && !explicitlyStopped && mode === 'active' && (!releasePending || recoveryIsolated);
    const inputReadiness = {
      scope: !allowed ? 'blocked' : recoveryIsolated ? 'verified-targets-only' : 'verified-targets',
      activeTarget: active ? {id:active.id, status:!allowed ? 'blocked' : active.cold || !active.verified ? 'recovery-required'
        : active.needsObservation ? 'observation-required' : 'ready-for-live-verification', releaseAcknowledged:active.releaseAcknowledged === true} : null,
      release:releasePending ? recoveryIsolated ? 'unconfirmed-isolated' : 'unconfirmed-blocking' : 'no-pending-recovery',
      ...(releasePending ? {recovery:recoveryIsolated
        ? 'Continue with a live target or create a new tab. Historical browser input stays isolated and is retried on its original connection; it does not need manual cleanup before using another target.'
        : 'Resume a live target to retry input release. Shared native input must be released before control can continue.'} : {}),
    };
    return json({version: PROTOCOL_VERSION, mode, activeTargetId, releasePending, releaseErrors, recoveryIsolated, explicitlyStopped, stopInfo,
      targets: [...selected.values()], userActivity: [...userActivity.values()], inputReadiness, closed});
  }
  function forgetTarget(id) {
    selected.delete(id); userActivity.delete(id); observedActivity.delete(id); previews.delete(id);
    if (activeTargetId === id) activeTargetId = [...selected.values()].findLast(target => target.verified && !target.cold)?.id ?? null;
  }
  async function persist() {
    try { await storage.write('controller.json', snapshot()); }
    catch (error) { persistenceFailures.add(error); throw error; }
  }
  function response(work) {
    return Promise.resolve().then(work).then(result => json({ok: true, ...result}))
      .catch(error => ({ok: false, error: errorJSON(error), state: snapshot()}));
  }
  function serial(work) {
    const result = tail.then(work);
    tail = result.then(() => undefined, () => undefined);
    return result;
  }
  function alive() {
    if (closed) fail('CONTROLLER_CLOSED', 'Controller is closed');
    if (mode === 'closing') fail('CONTROLLER_CLOSING', 'Controller is closing');
    if (mode === 'close_failed' || closedBackends.size) fail('CLOSE_FAILED', 'Retry close before using this controller');
  }
  function controlAllowed() {
    alive();
    if (mode !== 'active' || releasePending && !recoveryIsolated) fail('CONTROL_STOPPED', `Control is blocked (${mode})`);
  }
  function checkOperation(operationEpoch) {
    if (operationEpoch !== epoch) fail('CONTROL_STOPPED', 'Operation interrupted by cancellation or shutdown');
  }
  function targetFor(id = activeTargetId, identity) {
    const target = selected.get(id);
    if (!target) fail('TARGET_NOT_SELECTED', 'Select a target first', {targetId: id});
    if (identity !== undefined && !sameIdentity(target.identity, identity)) fail('TARGET_IDENTITY_CHANGED', 'The approved target occurrence changed', {targetId: id});
    const backend = backends.get(target.backend);
    if (!backend) fail('BACKEND_UNAVAILABLE', `Backend ${target.backend} is not configured`);
    return {target, backend};
  }
  async function verify(target, backend, cold = false, operationEpoch = epoch, signal) {
    checkOperation(operationEpoch);
    const recovery = signal === undefined && aborter.signal.aborted ? new AbortController() : null;
    if (recovery) recoveryOperations.add(recovery);
    signal ??= recovery?.signal ?? aborter.signal;
    try {
      const result = await readOperation(() => backend.verify(json(target), {cold, signal}), signal);
      checkOperation(operationEpoch);
      if (result?.valid !== true) {
        const error = verificationFailure(result, target.id);
        if (!['CONTENT_INIT_FAILED','CONTENT_INJECTION_FAILED','CONTENT_FAILURE','VERIFICATION_UNAVAILABLE'].includes(error.code)) target.verified = false;
        throw error;
      }
      const current = assertTarget(result.target ?? target, target.backend);
      if (current.id !== target.id || !sameIdentity(current.identity, target.identity)) {
        target.verified = false;
        fail('TARGET_IDENTITY_CHANGED', 'Backend returned a different target occurrence', {targetId: target.id});
      }
      if (cold) checkExpected(current, {url: target.url, title: target.title});
      Object.assign(target, current);
      return target;
    } finally { if (recovery) recoveryOperations.delete(recovery); }
  }
  async function releaseAll({ dismissDialogs = false } = {}) {
    recoveryIsolated = false;
    const failures = [];
    for (const target of selected.values()) if (!backends.has(target.backend) && !target.releaseAcknowledged)
      failures.push({backend:target.backend,targetId:target.id,code:'BACKEND_UNAVAILABLE',message:'The original input backend is unavailable; release is unconfirmed',released:false});
    // Old journals may record a hardware obligation without a selected window.
    // Disabling that backend is not a release receipt, including at cold start.
    for (const error of releaseErrors) if (!backends.has(error.backend) && !failures.some(item => item.backend === error.backend))
      failures.push(error);
    for (const [name, backend] of backends) {
      if (closedBackends.has(name)) continue;
      try {
        const result = await backend.release({targets: [...selected.values()].filter(target => target.backend === name).map(json), dismissDialogs});
        const released = new Set(result?.releasedTargetIds ?? []);
        for (const target of selected.values()) if (target.backend === name && (inputReleased(result) || released.has(target.id))) target.releaseAcknowledged = true;
        for (const id of result?.retiredTargetIds ?? []) {
          if (selected.get(id)?.backend !== name) continue;
          forgetTarget(id);
        }
        if (!inputReleased(result)) {
          failures.push({backend: name, ...result, released: false});
        }
      } catch (error) { failures.push({backend: name, ...errorJSON(error)}); }
    }
    releaseErrors = failures;
    releasePending = failures.length > 0;
    if (releasePending) mode = 'release_failed';
    let persistenceError;
    try { await persist(); } catch (error) { persistenceError = error; }
    if (releasePending) fail('RELEASE_FAILED', 'Some input release obligations remain unconfirmed',
      persistenceError ? [...failures, {stage: 'persist-release', ...errorJSON(persistenceError)}] : failures);
    if (persistenceError) throw persistenceError;
  }
  function pruneReleaseErrors(acknowledged) {
    const remaining = item => {
      if (acknowledged(item)) return null;
      const value = {...item};
      let nested = false, retained = false;
      for (const key of ['failures','errors']) if (Array.isArray(item[key]) && item[key].length) {
        nested = true; value[key] = item[key].map(remaining).filter(Boolean);
        retained ||= value[key].length > 0;
      }
      if (item.result) {nested = true; value.result = remaining(item.result); retained ||= !!value.result;}
      return nested && !retained ? null : value;
    };
    releaseErrors = releaseErrors.map(remaining).filter(Boolean);
  }
  function settleTargetRelease(targetId) {
    pruneReleaseErrors(item => item.targetId === targetId);
    releasePending = releaseErrors.length > 0;
    if (!releasePending) {
      recoveryIsolated = false;
      if (mode === 'release_failed') mode = explicitlyStopped ? 'stopped' : 'recovery_required';
    }
  }
  function refreshBrowserReleases() {
    const acknowledged = new Set([...selected.values()].filter(t => t.releaseAcknowledged).map(t => t.id));
    pruneReleaseErrors(item => item.targetId && acknowledged.has(item.targetId));
    releasePending = releaseErrors.length > 0;
  }
  function isolateBrowserRecovery() {
    if (explicitlyStopped || typeof backends.get('browser')?.releaseTarget !== 'function' ||
        releaseErrors.some(item => item.backend !== 'browser')) return false;
    recoveryIsolated = releasePending;
    mode = 'active'; activeTargetId = null; aborter = new AbortController();
    return true;
  }
  async function containTargetFailure(target, error) {
    const backend = backends.get(target.backend);
    if (target.backend === 'native' && mode === 'active' && !persistenceFailures.has(error) &&
        (recoveryIsolated || typeof backends.get('browser')?.releaseTarget === 'function')) {
      // All native targets share the hardware journal. Settle that journal
      // without releasing independent browser tabs or clearing their debts.
      const operationEpoch = epoch;
      for (const item of selected.values()) if (item.backend === 'native' && !item.releaseAcknowledged) item.needsObservation = true;
      target.verified = false; target.needsObservation = true;
      const releasedTargetIds = await releaseNativeInputs(operationEpoch);
      checkOperation(operationEpoch);
      refreshBrowserReleases();
      await persist(); checkOperation(operationEpoch);
      error.details = {...error.details, release:{released:true}, releasedTargetIds, targetId:target.id,
        recoveryRequired:true, observationRequired:true};
      return;
    }
    // Native input is shared hardware. Browser input belongs to an occurrence:
    // quarantine only that occurrence, retaining healthy targets' authority.
    if (persistenceFailures.has(error) || target.backend !== 'browser' || typeof backend?.releaseTarget !== 'function') {
      block('faulted'); await releaseAll(); return;
    }
    const operationEpoch = epoch;
    target.verified = false; target.needsObservation = true;
    let release = error?.details?.release;
    if (!inputReleased(release) && !target.releaseAcknowledged) {
      try { release = await backend.releaseTarget(json(target), {dismissDialogs:false}); }
      catch (failure) { release = {released:false, error:errorJSON(failure)}; }
      checkOperation(operationEpoch);
    }
    if (inputReleased(release)) target.releaseAcknowledged = true;
    if (!target.releaseAcknowledged) {
      releaseErrors = [...releaseErrors.filter(item => item.targetId !== target.id),
        {backend:'browser', targetId:target.id, released:false, result:release}];
    }
    refreshBrowserReleases();
    if (releasePending) recoveryIsolated = true;
    await persist(); checkOperation(operationEpoch);
    error.details = {...error.details, targetId:target.id, observationRequired:true, recoveryRequired:true,
      ...(release ? {release} : {}), ...(target.releaseAcknowledged ? {releasedTargetIds:[target.id]} : {}),
      notice:'This browser target requires recovery. Other verified browser targets remain usable. Observe before continuing; do not replay uncertain input.'};
    if (!target.releaseAcknowledged) fail('RELEASE_FAILED', 'This browser target has unconfirmed input release; it remains quarantined', error.details);
  }
  async function releaseNativeInputs(operationEpoch) {
    const releasedTargetIds = [];
    // Native helpers share hardware input across applications. Browser isolation
    // must never turn an unresolved native key/button into permission to continue.
    const native = backends.get('native');
    if (!native && (releaseErrors.some(item => item.backend === 'native') || [...selected.values()].some(item => item.backend === 'native' && !item.releaseAcknowledged)))
      fail('RELEASE_FAILED','The native backend is unavailable and its original hardware input release is unconfirmed');
    if (native) {
      let result;
      try {
        result = await native.release({targets:[...selected.values()].filter(t => t.backend === 'native').map(json),dismissDialogs:false});
        checkOperation(operationEpoch);
        if (!inputReleased(result)) fail('RELEASE_FAILED','Native input release remains unconfirmed',result);
      } catch (error) {
        if (operationEpoch === epoch) {
          block('release_failed');
          releaseErrors = [...releaseErrors.filter(item => item.backend !== 'native'),{backend:'native',...errorJSON(error),released:false}];
          await persist();
        }
        throw error;
      }
      for (const item of selected.values()) if (item.backend === 'native') {
        item.releaseAcknowledged = true; releasedTargetIds.push(item.id);
      }
      releaseErrors = releaseErrors.filter(item => item.backend !== 'native');
    }
    return releasedTargetIds;
  }
  async function recoverControl(target) {
    const backend = backends.get('browser');
    if (target?.backend !== 'native' && typeof backend?.releaseTarget !== 'function') {
      await releaseAll();
      return {release:{released:true},releasedTargetIds:[...selected.keys()]};
    }
    const operationEpoch = epoch;
    const releasedTargetIds = await releaseNativeInputs(operationEpoch);
    checkOperation(operationEpoch);
    if (target?.backend === 'browser') {
      target.verified = false;
      let result;
      try {
        result = await backend.releaseTarget(json(target),{dismissDialogs:false});
        checkOperation(operationEpoch);
        if (!inputReleased(result)) fail('RELEASE_FAILED','This browser target has not acknowledged input release',result);
      } catch (error) {
        if (operationEpoch === epoch) {
          target.releaseAcknowledged = false; releasePending = true;
          releaseErrors = [...releaseErrors.filter(item => item.targetId !== target.id),{backend:'browser',targetId:target.id,...errorJSON(error),released:false}];
          await persist();
        }
        throw error;
      }
      if (result.retired === true) {
        forgetTarget(target.id);
        settleTargetRelease(target.id);
        await persist();
        fail('TARGET_NOT_FOUND','The original browser target is closed; discover a live target');
      }
      target.releaseAcknowledged = true;
      releasedTargetIds.push(target.id);
    }
    // Keep unconfirmed legacy targets visible and unverified, without asking
    // unrelated renderers/profiles to recover before this target can be used.
    refreshBrowserReleases();
    const pending = [...selected.values()].filter(item => item.backend === 'browser' && !item.releaseAcknowledged);
    if (pending.length && !releaseErrors.length) releaseErrors = [{backend:'browser',released:false,
      failures:pending.map(item => ({targetId:item.id,code:'STALE_TARGET',message:'This saved browser target still requires its own release receipt'}))}];
    releasePending = releaseErrors.length > 0;
    recoveryIsolated = releasePending;
    await persist(); checkOperation(operationEpoch);
    return {release:{released:true},releasedTargetIds};
  }
  function block(nextMode) {
    alive();
    mode = nextMode;
    if (nextMode === 'stopped') explicitlyStopped = true;
    recoveryIsolated = false;
    releasePending = true;
    epoch++;
    aborter.abort();
    for (const recovery of recoveryOperations) recovery.abort();
    for (const target of selected.values()) target.verified = false;
  }
  // Permission/history reads own no input and must not occupy the input lane.
  // They remain readable after a stop, while a newer stop still cancels them.
  async function passiveRead(work, callerSignal, operationEpoch) {
    alive();
    checkOperation(operationEpoch);
    const recovery = new AbortController();
    recoveryOperations.add(recovery);
    const signal = callerSignal ? AbortSignal.any([recovery.signal, callerSignal]) : recovery.signal;
    try {
      const result = await readOperation(() => work(signal), signal);
      checkOperation(operationEpoch);
      return result;
    } finally { recoveryOperations.delete(recovery); }
  }
  async function inventory(operationEpoch = epoch, callerSignal) {
    alive();
    checkOperation(operationEpoch);
    // Inventory is read-only, including after stop. Keep its wait interruptible
    // so discovery cannot hold the input/release lane or publish a late result.
    const recovery = aborter.signal.aborted ? new AbortController() : null;
    if (recovery) recoveryOperations.add(recovery);
    const controlSignal = recovery?.signal ?? aborter.signal;
    const signal = callerSignal ? AbortSignal.any([controlSignal, callerSignal]) : controlSignal;
    try {
      const targets = [], errors = [];
      for (const [name, backend] of backends) {
        try { targets.push(...(await readOperation(() => backend.listTargets({signal}), signal)).map(target => assertTarget(target, name))); }
        catch (error) {
          checkOperation(operationEpoch);
          if (signal.aborted) throw error;
          errors.push({backend: name, ...errorJSON(error)});
        }
        checkOperation(operationEpoch);
      }
      let browsers = [];
      try { browsers = await readOperation(() => backends.get('browser')?.listBrowsers?.({signal}) ?? [], signal); }
      catch (error) {
        checkOperation(operationEpoch);
        if (signal.aborted) throw error;
        errors.push({backend: 'browser', ...errorJSON(error)});
      }
      checkOperation(operationEpoch);
      if (signal.aborted) fail('CONTROL_STOPPED', 'Read interrupted by cancellation or shutdown');
      return {targets, browsers, errors};
    } finally { if (recovery) recoveryOperations.delete(recovery); }
  }

  const controller = {
    listTargets: ({signal} = {}) => {
      const operationEpoch = epoch;
      // Discovery owns no input. Do not queue a read behind an unrelated input,
      // release, or discovery; its own cancellation must remain immediately live.
      return response(() => inventory(operationEpoch, signal));
    },
    openTarget: (request = {}) => response(() => serial(async () => {
      alive();
      let recovered;
      const nativeLaunch = request.backend === 'native';
      if (nativeLaunch) {
        if (request.launch!==true || ['id','targetId','identity','pid','windowId'].some(key=>request[key]!==undefined)) fail('INVALID_TARGET','Native launch requires a fresh app path or bundleId and launch:true');
        if (request.path!==undefined && !(typeof request.path==='string'&&request.path.startsWith('/')&&request.path.endsWith('.app')) || request.path===undefined && !(typeof request.bundleId==='string'&&request.bundleId)) fail('INVALID_TARGET','Native launch requires an absolute .app path or explicit bundleId');
        if (typeof backends.get('native')?.openApplication!=='function') fail('UNSUPPORTED_OPERATION','This native backend cannot explicitly launch an application');
      }
      // An explicit new target may recover its input scope. An explicit stop
      // still needs resume; unrelated old browser obligations stay quarantined.
      if (!explicitlyStopped && ['recovery_required','faulted','release_failed'].includes(mode)) {
        const operationEpoch = epoch;
        if (!nativeLaunch) {
          const {browsers} = await inventory();
          if (!request.browserId || browsers.filter(item => item.id === request.browserId).length !== 1) fail('AMBIGUOUS_TARGET', 'Choose one connected browser ID');
        }
        recovered = await recoverControl(nativeLaunch ? {backend:'native'} : undefined); checkOperation(operationEpoch);
        aborter = new AbortController(); mode = 'active'; await persist();
      }
      controlAllowed();
      if (nativeLaunch) {
        const operationEpoch=epoch, backend=backends.get('native');
        let target;
        try {
          target=assertTarget(await backend.openApplication(request),'native');
          checkOperation(operationEpoch);
          await verify(target,backend,false,operationEpoch);
          checkOperation(operationEpoch);
          // Launch discovers a process; selection and application authorization
          // remain separate. Never activate, select, observe or persist it here.
          return {target,launched:true,...recovered};
        } catch(error) {
          if(target)error.details={...error.details,launched:true,target,notice:'The app was launched. Rediscover its windows; do not automatically repeat launch.'};
          throw error;
        }
      }
      const operationEpoch = epoch, backend = backends.get('browser');
      if (typeof backend?.newTab !== 'function') fail('UNSUPPORTED_OPERATION', 'This browser cannot create a tab without an existing target');
      const {browsers} = await inventory();
      checkOperation(operationEpoch);
      if (!request.browserId || browsers.filter(item => item.id === request.browserId).length !== 1) fail('AMBIGUOUS_TARGET', 'Choose one connected browser ID');
      let target;
      try {
        target = assertTarget(await backend.newTab(request.browserId, request.url, {signal: aborter.signal, sessionId: request.sessionId}), 'browser');
        checkOperation(operationEpoch);
        if (target.browserId !== request.browserId) fail('TARGET_IDENTITY_CHANGED', 'Created tab belongs to another browser');
        const current = assertTarget(await backend.select(json(target), {signal: aborter.signal}), 'browser');
        checkOperation(operationEpoch);
        if (current.id !== target.id || current.browserId !== request.browserId || !sameIdentity(current.identity, target.identity)) fail('TARGET_IDENTITY_CHANGED', 'Selection changed the created tab occurrence');
        Object.assign(target, current);
        await verify(target, backend, false, operationEpoch);
        selected.set(target.id, {...target, verified: true, cold: false, releaseAcknowledged:true});
        activeTargetId = target.id;
        await persist();
        checkOperation(operationEpoch);
        return {target: selected.get(target.id), ...recovered};
      } catch (error) {
        if (target) error.details = {...error.details, created: true, target,
          notice: 'A tab was created. Select this target after recovery; do not create another tab.'};
        if (target && operationEpoch === epoch) await containTargetFailure({...target, releaseAcknowledged:true}, error);
        throw error;
      }
    })),
    selectTarget: reference => response(() => serial(async () => {
      alive();
      const operationEpoch = epoch;
      const {targets, errors} = await inventory();
      checkOperation(operationEpoch);
      const matches = targets.filter(target => referenceMatches(target, reference));
      if (matches.length !== 1) fail(matches.length ? 'AMBIGUOUS_TARGET' : 'TARGET_NOT_FOUND',
        'Reference must match exactly one live target', {matches: matches.map(target => target.id), errors});
      const candidate = matches[0];
      const previous = selected.get(candidate.id);
      if (previous && !sameIdentity(previous.identity, candidate.identity)) fail('TARGET_IDENTITY_CHANGED', 'Target ID was reused');
      if (previous?.cold) checkExpected(candidate, {url: previous.url, title: previous.title});
      if (reference?.identity && !sameIdentity(reference.identity, candidate.identity)) fail('TARGET_IDENTITY_CHANGED', 'Reference identity does not match the live occurrence');
      checkExpected(candidate, reference?.expected);
      const backend = backends.get(candidate.backend);
      const controlling = mode === 'active' && !previous?.cold && (!releasePending || recoveryIsolated && (!previous || previous.verified));
      try {
        const target = assertTarget(controlling ? await backend.select(candidate, {signal: aborter.signal}) : candidate, candidate.backend);
        checkOperation(operationEpoch);
        if (target.id !== candidate.id || !sameIdentity(target.identity, candidate.identity)) fail('TARGET_IDENTITY_CHANGED', 'Selection changed occurrence');
        await verify(target, backend, previous?.cold ?? false, operationEpoch);
        checkOperation(operationEpoch);
        // Selection cannot bypass cold recovery or a previous stop.
        Object.assign(target, {verified: controlling, cold: previous?.cold ?? false,
          releaseAcknowledged: previous ? previous.releaseAcknowledged === true : true,
          ...(previous?.needsObservation ? {needsObservation: true} : {})});
        selected.set(target.id, target);
        activeTargetId = target.id;
        await persist();
        return {target, state: snapshot()};
      } catch (error) {
        if (controlling && operationEpoch === epoch) await containTargetFailure(previous ?? {...candidate, releaseAcknowledged:true}, error);
        throw error;
      }
    })),
    observe: (request = {}) => {
      const operationEpoch = epoch;
      return response(() => passiveRead(callerSignal => serial(async () => {
        alive();
        checkOperation(operationEpoch);
        callerSignal.throwIfAborted();
        const {target, backend} = targetFor(request.targetId, request.targetIdentity);
        if (target.provider === 'extension' || target.backend === 'extension' || target.id.startsWith('extension:')) controlAllowed(target);
        if (target.cold) fail('RECOVERY_REQUIRED', 'Resume and verify the saved occurrence before observing');
        // Read-only observation remains available after stop on supported backends,
        // but a second stop/close must also cancel that recovery read.
        const recovery = aborter.signal.aborted ? new AbortController() : null;
        if (recovery) recoveryOperations.add(recovery);
        try {
          const controlSignal = recovery?.signal ?? aborter.signal;
          const signal = AbortSignal.any([controlSignal, callerSignal]);
          await verify(target, backend, false, operationEpoch, signal);
          checkOperation(operationEpoch);
          const activitySequence = userActivity.get(target.id)?.sequence ?? 0;
          let observation = await readOperation(() => backend.observe(json(target), {...request, signal, format: request.format ?? 'both'}), signal);
          signal.throwIfAborted();
          checkOperation(operationEpoch);
          // The sidebar bridge already supplies encoded bytes as base64. Move
          // those bytes into this request's private attachment channel before
          // the controller's JSON boundary duplicates the large payload.
          const screenshot = observation.screenshot;
          if (typeof request.captureImage === 'function' && screenshot && screenshot.captureId === undefined) {
            let encoded = screenshot.base64 || screenshot.data;
            if (!encoded && typeof screenshot.dataUrl === 'string') encoded = /^data:image\/[\w+.-]+;base64,(.+)$/.exec(screenshot.dataUrl)?.[1];
            if (typeof encoded === 'string') {
              const captureId = await request.captureImage(Buffer.from(encoded, 'base64'));
              const {base64, data, dataUrl, ...metadata} = screenshot;
              observation = {...observation, screenshot: {...metadata, captureId}};
            }
          }
          const activity = observation.userActivity, previous = userActivity.get(target.id);
          if (activity?.sequence && (previous?.documentId !== activity.documentId || previous.sequence < activity.sequence)) {
            userActivity.set(target.id, { ...activity, targetId: target.id });
          }
          observedActivity.set(target.id, activity?.sequence ?? activitySequence);
          delete target.needsObservation;
          await persist();
          checkOperation(operationEpoch);
          return {targetId: target.id, observation, userActivity: userActivity.get(target.id) ?? null,
            observedUserActivitySequence: observedActivity.get(target.id) ?? 0};
        } finally { if (recovery) recoveryOperations.delete(recovery); }
      }), request.signal, operationEpoch));
    },
    act: (request = {}) => response(() => serial(async () => {
      const dialogAction = ['getDialog', 'handleDialog'].includes(request.action);
      alive();
      const operationEpoch = epoch;
      const {target, backend} = targetFor(request.targetId, request.targetIdentity);
      if (!dialogAction) controlAllowed(target);
      if (target.cold || !dialogAction && !target.verified) fail('RECOVERY_REQUIRED', 'Resume this target before acting');
      if (!dialogAction && request.action !== 'navigationState' && target.needsObservation) fail('OBSERVATION_REQUIRED', 'The view changed during input. Observe this same target before continuing; do not replay uncertain input.', {inputDispatched: false, observationRequired: true});
      // A clean shutdown receipt survives another restart, but never a new
      // dispatch. Persist invalidation first so a crash cannot reuse the receipt.
      const acknowledgedBefore = target.releaseAcknowledged;
      const reading = ['getDialog','getDOM','domSnapshot','navigationState','hitTest','siteTools','cursor',
        'fileChooserArm','fileChooserPoll','fileChooserCancel','clipboardRead','clipboardReadText'].includes(request.action);
      let result;
      const recovery = dialogAction && aborter.signal.aborted ? new AbortController() : null;
      if (recovery) recoveryOperations.add(recovery);
      try {
        const signal = recovery?.signal ?? aborter.signal;
        try { await verify(target, backend, false, operationEpoch, signal); }
        catch (error) {
          error.details = {...error.details, inputDispatched:false};
          throw error;
        }
        if (dialogAction) alive(); else controlAllowed(target);
        if (!reading && target.releaseAcknowledged) { target.releaseAcknowledged = false; await persist(); checkOperation(operationEpoch); }
        result = await backend.act(json(target), {...request, signal});
        if (operationEpoch !== epoch) fail('CONTROL_STOPPED', 'Action interrupted by cancellation or shutdown');
        const selfClosed = target.backend === 'browser' && result?.inputDispatched === true &&
          inputReleased(result.release) && result.release.retired === true && !result.target;
        if (result?.closedTargetId && (result.closedTargetId !== target.id || request.action !== 'closeTab' && !selfClosed))
          fail('TARGET_IDENTITY_CHANGED', 'Action closed an unrelated target');
        if (result?.target) {
          const current = assertTarget(result.target, target.backend);
          if (current.id === target.id && !sameIdentity(current.identity, target.identity)) fail('TARGET_IDENTITY_CHANGED', 'Action changed occurrence');
          const navigation = ['navigate', 'back', 'forward', 'reload'].includes(request.action);
          const replaced = navigation && result.replacedTargetId === target.id && target.provider === 'extension' && current.provider === 'extension' &&
            ['instanceId', 'browserInstanceId', 'epoch', 'tabId'].every(key => current.identity[key] === target.identity[key]);
          if (current.id !== target.id && request.action !== 'newTab' && !replaced) fail('TARGET_IDENTITY_CHANGED', 'Action returned another target');
          const previous = selected.get(current.id);
          if (previous && !sameIdentity(previous.identity, current.identity)) fail('TARGET_IDENTITY_CHANGED', 'Action reused a selected target ID');
          if (current.id !== target.id) await verify(current, backend, false, operationEpoch, signal);
          if (operationEpoch !== epoch) fail('CONTROL_STOPPED', 'Action interrupted by cancellation or shutdown');
          if (replaced) forgetTarget(target.id);
          selected.set(current.id, {...current, verified: true, cold: false,
            ...(previous?.needsObservation ? {needsObservation:true} : {})});
          activeTargetId = current.id;
          // Consumers replace their binding metadata from this receipt. Return
          // the verified, normalized descriptor, including freshly derived
          // control routes, rather than the backend's undecorated target.
          result = {...result,target:json(current)};
        }
        if (result?.observationRequired === true && selected.has(result?.target?.id ?? target.id))
          selected.get(result?.target?.id ?? target.id).needsObservation = true;
        if (result?.closedTargetId) {
          forgetTarget(result.closedTargetId);
          if (inputReleased(result.release)) settleTargetRelease(result.closedTargetId);
        }
        if (inputReleased(result?.release)) {
          const current = selected.get(result?.target?.id ?? target.id);
          if (current) current.releaseAcknowledged = true;
        }
        await persist();
        checkOperation(operationEpoch);
        return {targetId: result?.target?.id ?? target.id, result: result ?? {}};
      }
      catch (error) {
        if (error.details?.inputDispatched === false && acknowledgedBefore && error.details?.release === undefined) {
          target.releaseAcknowledged = true; await persist(); checkOperation(operationEpoch);
        }
        let recoveredView = false;
        if (operationEpoch === epoch && changedViewError(error) && typeof error.details?.inputDispatched === 'boolean') {
          try {
            let release = error.details.release;
            if (error.details.inputDispatched && release === undefined && typeof backend.releaseTarget === 'function') {
              try { release = await backend.releaseTarget(json(target), {dismissDialogs: false}); }
              catch (failure) { release = {released: false, error: errorJSON(failure)}; }
              checkOperation(operationEpoch);
              error.details = {...error.details, release};
            }
            if (release === undefined && !error.details.inputDispatched || inputReleased(release)) {
              if (error.details.inputDispatched) target.needsObservation = true;
              error.details = {...error.details, observationRequired: true};
              await persist(); checkOperation(operationEpoch);
              recoveredView = true;
            }
          } catch (failure) {
            if (operationEpoch === epoch) await containTargetFailure(target, failure);
            throw failure;
          }
        }
        const unresolvedLocator = ['locator','domSnapshot'].includes(request.action) && error.details?.inputDispatched !== true && ['LOCATOR_NOT_FOUND', 'AMBIGUOUS_LOCATOR', 'UNSUPPORTED_LOCATOR', 'LOCATOR_NOT_ACTIONABLE', 'LOCATOR_NOT_STABLE', 'STALE_ELEMENT', 'STALE_OBSERVATION', 'FRAME_NOT_FOUND', 'FRAME_DETACHED'].includes(error.code);
        const recoverableDialog = ['JS_DIALOG_OPEN', 'STALE_DIALOG'].includes(error.code);
        if (inputReleased(error.details?.release)) {
          // A native helper owns one hardware input stream; browser release is
          // scoped to one tab. Tell callers exactly which held inputs were cleared.
          error.details.releasedTargetIds = target.backend === 'native'
            ? [...selected.values()].filter(item => item.backend === 'native').map(item => item.id) : [target.id];
          for (const id of error.details.releasedTargetIds) if (selected.has(id)) selected.get(id).releaseAcknowledged = true;
          await persist(); checkOperation(operationEpoch);
        }
        const failedRelease = error.details?.release !== undefined && !inputReleased(error.details.release);
        if (operationEpoch === epoch && (failedRelease || !recoveredView && !recoverableActionError(error, request.action ?? request.type) && !unresolvedLocator && !recoverableDialog)) {
          await containTargetFailure(target, error);
        }
        throw error;
      }
      finally { if (recovery) recoveryOperations.delete(recovery); }

    })),
    stop: (request = {}) => {
      try { block('stopped'); } catch (error) { return response(() => { throw error; }); }
      stopInfo = {at: new Date().toISOString(), source: ['tool','interface','api'].includes(request.source) ? request.source : 'api',
        ...(typeof request.sessionId === 'string' ? {sessionId: request.sessionId} : {})};
      return response(() => serial(async () => { await releaseAll({dismissDialogs:true}); return {state: snapshot()}; }));
    },
    // Lifecycle cleanup cancels dispatch and releases input, but is not a user
    // decision to stop future work. An existing explicit stop still wins.
    interrupt: () => {
      try { block(explicitlyStopped ? 'stopped' : 'recovery_required'); } catch (error) { return response(() => { throw error; }); }
      return response(() => serial(async () => {
        try { await releaseAll(); }
        catch (error) {
          // A completed lifecycle interruption must not make unrelated future
          // sessions pay the old browser's release debt. Native failures and
          // explicit stops retain their global barrier.
          if (error.code === 'RELEASE_FAILED' && isolateBrowserRecovery()) await persist();
          throw error;
        }
        return {state: snapshot()};
      }));
    },
    notifyUserActivity: (request = {}) => response(() => {
      alive();
      const {target} = targetFor(request.targetId);
      const previous = userActivity.get(target.id);
      const activity = {targetId: target.id, sequence: (previous?.sequence ?? 0) + 1, at: new Date().toISOString(), kind: request.kind ?? 'interaction'};
      userActivity.set(target.id, activity);
      return {activity, state: snapshot()};
    }),
    resume: (request = {}) => response(() => serial(async () => {
      alive();
      if (closedBackends.size) fail('CLOSE_FAILED', 'Some backends are already closed; retry close');
      const operationEpoch = epoch;
      if (request.browserId !== undefined) {
        if (typeof request.browserId !== 'string' || !request.browserId || request.targetId !== undefined || request.targetIdentity !== undefined)
          fail('INVALID_ARGUMENT', 'Resume either an exact target or one connected browser ID');
        const connected = async () => {
          const {browsers} = await inventory(operationEpoch);
          const matches = browsers.filter(browser => browser.id === request.browserId && browser.connected !== false && !browser.pairingRequired);
          if (matches.length !== 1) fail('AMBIGUOUS_TARGET', 'Choose one connected browser ID');
          return matches[0];
        };
        await connected();
        // No target is needed to recover an empty browser. Native hardware must
        // still release; unresolved old browser occurrences stay quarantined.
        const recovered = await recoverControl(); checkOperation(operationEpoch);
        const browserRecovery = await backends.get('browser')?.recoverBrowser?.(request.browserId);
        checkOperation(operationEpoch);
        // A fresh browser ID can refer to another incarnation. Retire only
        // obligations acknowledged by this exact live connection receipt.
        if (browserRecovery?.connection) {
          const isolated = new Set(browserRecovery.isolatedTabs.map(item=>item.tabId));
          for (const target of selected.values()) if (target.provider === 'extension' &&
            ['instanceId','browserInstanceId','epoch'].every(key=>target.identity?.[key]===browserRecovery.connection[key])) {
            target.releaseAcknowledged = !isolated.has(target.identity.tabId);
            if (!target.releaseAcknowledged) {target.verified=false;target.needsObservation=true;}
          }
          pruneReleaseErrors(item => item.connection && sameIdentity(item.connection,browserRecovery.connection));
        }
        if (browserRecovery?.isolatedTabs?.length) releaseErrors.push({backend:'browser', browserId:request.browserId,
          ...(browserRecovery.connection ? {connection:browserRecovery.connection} : {}), released:false, failures:browserRecovery.isolatedTabs});
        refreshBrowserReleases();
        const browser = await connected(); checkOperation(operationEpoch);
        aborter = new AbortController(); mode = 'active'; explicitlyStopped = false;
        await persist(); checkOperation(operationEpoch);
        return {browser, state: snapshot(), ...recovered, ...(browserRecovery ? {browserRecovery} : {})};
      }
      const {target, backend} = targetFor(request.targetId, request.targetIdentity);
      let selecting = false;
      const recovery = aborter.signal.aborted ? new AbortController() : null;
      if (recovery) recoveryOperations.add(recovery);
      const signal = recovery?.signal ?? aborter.signal;
      try {
        let recovered;
        if (releasePending || mode === 'recovery_required') {
          recovered = await recoverControl(target);
          checkOperation(operationEpoch);
        }
        await verify(target, backend, target.cold, operationEpoch, signal);
        checkOperation(operationEpoch);
        selecting = true;
        const current = await backend.select(json(target), {signal});
        checkOperation(operationEpoch);
        const resumed = assertTarget(current, target.backend);
        if (resumed.id !== target.id || !sameIdentity(resumed.identity, target.identity)) fail('TARGET_IDENTITY_CHANGED', 'Resume selection changed occurrence');
        if (target.cold) checkExpected(resumed, {url: target.url, title: target.title});
        await verify(resumed, backend, target.cold, operationEpoch, signal);
        checkOperation(operationEpoch);
        if (mode !== 'active') aborter = new AbortController();
        Object.assign(target, resumed, {verified: true, cold: false});
        activeTargetId = target.id;
        mode = 'active';
        explicitlyStopped = false;
        await persist();
        checkOperation(operationEpoch);
        return {target, state: snapshot(), ...recovered};
      } catch (error) {
        if (selecting && operationEpoch === epoch) await containTargetFailure(target, error);
        throw error;
      } finally { if (recovery) recoveryOperations.delete(recovery); }
    })),
    resolveBrowserRelease: (request = {}) => response(() => serial(async () => {
      alive();
      const operationEpoch = epoch;
      if (!releasePending || JSON.stringify(releaseErrors) !== request.expectedReleaseErrors)
        fail('RECOVERY_CHANGED', 'Release obligations changed. Review the current targets again.');
      const {target, backend} = targetFor(request.targetId, request.targetIdentity);
      if (!request.targetIdentity || target.releaseAcknowledged || target.backend !== 'browser' ||
          !['extension', 'dsh'].includes(target.provider) || !['retry', 'confirm'].includes(request.operation))
        fail('RECOVERY_CHANGED', 'Choose a reviewed browser target with an unconfirmed release.');
      const retired = request.operation === 'confirm';
      const release = retired ? await backend.confirmClosedTargets([json(target)])
        : await backend.releaseTarget(json(target), {dismissDialogs:false, reviewed:true});
      checkOperation(operationEpoch);
      if (!inputReleased(release)) fail('RELEASE_FAILED', 'The original target has not acknowledged release.', release);
      if (retired || release.retired === true) {
        const wasActive = activeTargetId === target.id;
        forgetTarget(target.id);
        if (wasActive) activeTargetId = null;
      } else {
        target.releaseAcknowledged = true;
        // Release may detach the input driver. A future action needs a fresh binding.
        target.verified = false;
      }
      settleTargetRelease(target.id);
      await persist();
      checkOperation(operationEpoch);
      return {targetId:target.id, release, state:snapshot()};
    })),
    getState: () => response(async () => ({state: snapshot()})),
    preview: (request = {}) => response(async () => {
      alive();
      const operationEpoch = epoch;
      const {target, backend} = targetFor(request.targetId, request.targetIdentity);
      if (target.cold) fail('RECOVERY_REQUIRED', 'The saved target has not been verified');
      if (typeof backend.preview !== 'function') fail('UNSUPPORTED_OPERATION', 'This backend does not provide monitor frames');
      let capture = previews.get(target.id);
      if (!capture) {
        // Capturing monitor frames must not occupy the serial input/recovery lane.
        capture = (async () => {
          const current = await backend.verify(json(target), {monitoring: true});
          checkOperation(operationEpoch);
          if (current?.valid !== true) fail(current?.error?.code ?? 'TARGET_IDENTITY_CHANGED', current?.reason ?? 'Preview target is no longer available');
          if (current.target && (current.target.id !== target.id || !sameIdentity(current.target.identity, target.identity))) fail('TARGET_IDENTITY_CHANGED', 'Preview target is no longer available');
          const preview = await backend.preview(json(target));
          return { ...preview, active: preview.active ?? current.target?.active === true, isDetached: current.target?.isDetached === true };
        })().finally(() => { if (previews.get(target.id) === capture) previews.delete(target.id); });
        previews.set(target.id, capture);
      }
      let timer;
      const preview = await Promise.race([capture, new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error('Monitor capture timed out; input remains available'), {code: 'PRESENTATION_TIMEOUT'})), 12000);
      })]).finally(() => clearTimeout(timer));
      checkOperation(operationEpoch);
      const latest = selected.get(target.id);
      if (latest !== target) {
        if (latest && sameIdentity(latest.identity, target.identity)) fail('STALE_OBSERVATION', 'The target was updated during capture');
        fail('TARGET_IDENTITY_CHANGED', 'The monitored target changed');
      }
      return {target, preview};
    }),
    stopPreview: (request = {}) => response(async () => {
      alive();
      const target = selected.get(request.targetId), backend = backends.get(target?.backend);
      if (typeof backend?.stopPreview === 'function') await backend.stopPreview(target.id);
      return {released: true};
    }),
    focus: (request = {}) => response(() => serial(async () => {
      alive();
      const operationEpoch = epoch;
      let target, backend;
      if (request.reference) {
        const reference = request.reference;
        if (!reference.identity || typeof reference.id !== 'string') fail('TARGET_IDENTITY_REQUIRED', 'Opening a target reference requires its original identity');
        const matches = (await inventory()).targets.filter(value => value.id === reference.id && sameIdentity(value.identity, reference.identity));
        if (matches.length !== 1) fail('TARGET_IDENTITY_CHANGED', 'The referenced application or browser occurrence is no longer available');
        target = matches[0]; backend = backends.get(target.backend);
        checkExpected(target, reference.expected);
      } else ({target, backend} = targetFor(request.targetId, request.targetIdentity));
      if (target.cold) fail('RECOVERY_REQUIRED', 'Resume and verify the saved target before opening it');
      const recovery = aborter.signal.aborted ? new AbortController() : null;
      if (recovery) recoveryOperations.add(recovery);
      const signal = recovery?.signal ?? aborter.signal;
      try {
        await verify(target, backend, false, operationEpoch, signal);
        if (typeof backend.focus !== 'function') fail('UNSUPPORTED_OPERATION', 'This backend cannot open the selected target');
        const result = await backend.focus(json(target), {signal});
        checkOperation(operationEpoch);
        await persist();
        return {targetId: target.id, result, state: snapshot()};
      } finally { if (recovery) recoveryOperations.delete(recovery); }
    })),
    // Hand the screen back while keeping the selection, so a model that stops to ask
    // the user something does not hold the monitor while it waits for the answer.
    away: (request = {}, {isCurrent} = {}) => response(() => serial(async () => {
      alive();
      if (isCurrent && !isCurrent()) return {away: false, state: snapshot()};
      if (!selected.size || !activeTargetId) return {away: false, state: snapshot()};
      const {target, backend} = request.targetId ? targetFor(request.targetId, request.targetIdentity) : targetFor();
      // Only the Hyprland helper ever takes the view away from the user. Elsewhere there is
      // nothing to give back, so the hand-back is a no-op rather than an error the caller
      // would report on every turn end.
      if (typeof backend.away !== 'function') return {away: false, state: snapshot()};
      const relinquish = request.relinquish === true;
      const operationEpoch = epoch;
      const acknowledge = async release => {
        if (!inputReleased(release)) return {};
        checkOperation(operationEpoch);
        // The native helper releases its one hardware stream. A hand-back does
        // not establish anything about unrelated browser occurrences.
        const releasedTargetIds = target.backend === 'native'
          ? [...selected.values()].filter(item => item.backend === 'native').map(item => item.id) : [target.id];
        for (const id of releasedTargetIds) selected.get(id).releaseAcknowledged = true;
        if (target.backend === 'native') releaseErrors = releaseErrors.filter(item => item.backend !== 'native');
        refreshBrowserReleases();
        await persist(); checkOperation(operationEpoch);
        return {release, releasedTargetIds};
      };
      try {
        const result = await backend.away(json(target), {relinquish});
        checkOperation(operationEpoch);
        if (result?.release !== undefined && !inputReleased(result.release))
          fail('RELEASE_FAILED', 'Hand-back did not confirm input release', {release:result.release});
        const receipt = await acknowledge(result?.release);
        return {targetId: target.id, relinquish, away: typeof result === 'boolean' ? result : result?.away === true, ...receipt, state: snapshot()};
      } catch (error) {
        if (operationEpoch !== epoch) throw error;
        if (inputReleased(error.details?.release) && !persistenceFailures.has(error)) {
          try { error.details = {...error.details, ...await acknowledge(error.details.release)}; }
          catch (failure) { if (operationEpoch === epoch) { block('faulted'); await releaseAll(); } throw failure; }
          throw error;
        }
        block('faulted');
        await releaseAll();
        throw error;
      }
    })),
    permissions: ({signal} = {}) => {
      const operationEpoch = epoch;
      return response(() => passiveRead(async readSignal => {
      const backend = backends.get('native');
      if (!backend || typeof backend.permissions !== 'function') return {permissions: {available: false, platform: process.platform}};
      return {permissions: {available: true, ...await backend.permissions({signal:readSignal})}};
      }, signal, operationEpoch));
    },
    openPermissionSettings: (request = {}) => response(() => serial(async () => {
      alive();
      const backend = backends.get('native');
      if (!backend || typeof backend.openPermissionSettings !== 'function') fail('BACKEND_UNAVAILABLE', 'Native permission settings are unavailable');
      return {result: await backend.openPermissionSettings(request.permission)};
    })),
    deliveries: ({signal, id} = {}) => {
      const operationEpoch = epoch;
      return response(() => passiveRead(async readSignal => {
        const records = [];
        for (const backend of backends.values()) {
          readSignal.throwIfAborted();
          if (typeof backend.deliveries !== 'function') continue;
          const rows = await backend.deliveries({ signal: readSignal, id });
          for (const row of rows) if (id === undefined || row.id === id) records.push(row);
        }
        return { deliveries: records };
      }, signal, operationEpoch));
    },
    close: () => {
      if (closed) return response(async () => ({state: snapshot()}));
      if (closing) return closing;
      mode = 'closing'; releasePending = true; epoch++; aborter.abort();
      for (const recovery of recoveryOperations) recovery.abort();
      for (const target of selected.values()) target.verified = false;
      closing = response(() => serial(async () => {
        await releaseAll({dismissDialogs:true});
        // Backend teardown cancels its captures; a missing monitor frame cannot hold shutdown hostage.
        const failures = [];
        for (const [name, backend] of backends) {
          if (closedBackends.has(name)) continue;
          try { await backend.close(); closedBackends.add(name); }
          catch (error) { failures.push({backend: name, ...errorJSON(error)}); }
        }
        if (failures.length) { mode = 'close_failed'; await persist(); fail('CLOSE_FAILED', 'Backend close failed', failures); }
        mode = 'closed'; closed = true;
        try { await persist(); await storage.close(); }
        catch (error) { closed = false; mode = 'close_failed'; throw error; }
        return {state: snapshot()};
      })).finally(() => { closing = undefined; });
      return closing;
    },
  };
  try {
    if (saved && !explicitlyStopped && typeof backends.get('browser')?.releaseTarget === 'function' &&
        ([...selected.values()].some(target => target.backend === 'browser') || releaseErrors.some(item => item.backend === 'browser'))) {
      // Reconcile receipts once when loading the durable journal. Historical
      // browser occurrences stay cold; only shared hardware release can grant
      // a fresh target permission to proceed. No input or selection is replayed.
      try { await releaseAll(); }
      catch (error) { if (error.code !== 'RELEASE_FAILED') throw error; }
      isolateBrowserRecovery();
    }
    await persist();
  }
  catch (error) { await storage.close(); throw error; }
  return controller;
}

export {PROTOCOL_VERSION, BACKEND_CONTRACT, BROWSER_ACTIONS, OpenCUError} from '../protocol.mjs';
