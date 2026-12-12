import * as logs from '@deepseek-ai/dsh-session';

// Session 0.3 separates immutable log helpers from the store implementation.
const store = logs.appendPluginRecord ? logs : await import('@deepseek-ai/dsh-session-store');
export const { appendPluginRecord } = store;
