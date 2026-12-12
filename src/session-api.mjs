import * as logs from '@deepseek-ai/dsh-session';

// Session 0.3 separates immutable log helpers from the store implementation.
const store = logs.appendPluginRecord ? logs : await import('@deepseek-ai/dsh-session-store');
const data = logs.Session ? null : await import('@deepseek-ai/dsh-session-data');
function replay(id, events, header, inherited, mode, projections, service, seed = 'snapshot') {
  const log = logs.checkSessionLog(id, header, events, inherited, seed);
  return store.Session.fromData(new data.ArraySessionData(log, service), { mode, projections });
}
export const Session = logs.Session ?? {
  create(id, events, header, inherited, projections, service) {
    return replay(id, events, header, inherited, 'create', projections, service);
  },
  fromRestore(id, events, header, inherited, seed, projections, service) {
    return replay(id, events, header, inherited, 'restore', projections, service, seed);
  },
};
export const { appendPluginRecord, canonicalHeader, headerEquals } = store;
