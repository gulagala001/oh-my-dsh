import { textBoundary } from './text-boundary.mjs';
import { z } from 'zod';
import { directoryAt, resolveFilePath } from './file-paths.mjs';

const pathValue = value => typeof value === 'string' && value.trim() ? value : null;
const absolute = value => /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(value);
// Same successful first-party mutations as DSH's native deliverables view.
function mutationPath(name, raw) {
  if (name !== 'write' && name !== 'edit' && name !== 'str_replace_editor') return null;
  let args;
  try { args = JSON.parse(raw); } catch { return null; }
  if (!args || typeof args !== 'object') return null;
  if (name === 'write' && typeof args.content === 'string') return pathValue(args.file_path);
  if (name === 'edit' && typeof args.old_string === 'string' && args.old_string.length && typeof args.new_string === 'string' && args.old_string !== args.new_string) return pathValue(args.file_path);
  if (name === 'str_replace_editor' && (args.command === 'create' && typeof args.file_text === 'string'
    || args.command === 'str_replace' && typeof args.old_str === 'string' && args.old_str.length && (args.new_str === undefined || typeof args.new_str === 'string')
    || args.command === 'insert' && Number.isInteger(args.insert_line) && args.insert_line >= 0 && typeof args.new_str === 'string')) return pathValue(args.path);
  return null;
}
function mergeResources(items, added, time) {
  // The common path is one new output. Keep the previous projection intact
  // without reconstructing a map of every earlier file on each write.
  if (added.length === 1) {
    const item = { ...added[0], observedAt: time };
    const index = items.findIndex(previous => previous.id === item.id);
    const next = items.slice();
    if (index >= 0) next.splice(index, 1);
    next.push(item);
    return next;
  }
  const resources = new Map(items.map(item => [item.id, item]));
  for (const item of added) {
    resources.delete(item.id);
    resources.set(item.id, { ...item, observedAt: time });
  }
  return [...resources.values()];
}
export function foldOverview(state, event) {
  const data = event.data;
  if (event.type === 'working-directory/change') return { ...state,
    directories: [...(state.directories ?? []), { seq: event.seq, cwd: data.cwd }] };
  if (event.type === 'turn/start') return { ...state, turn: data.turn, outcome: null };
  if (event.type === 'user/message' && event.surfaceOp === 'append') {
    const sources = [];
    for (const block of data.message?.content ?? data.content ?? []) {
      const attachment = block.attachment;
      if (!attachment?.attachmentId) continue;
      if (block.type === 'image') sources.push({ id: `image:${attachment.attachmentId}`, kind: 'image', label: attachment.name || '图片', attachment });
      if (block.type === 'file') sources.push({ id: `file:${attachment.attachmentId}`, kind: 'file', label: attachment.name, file: attachment });
    }
    return sources.length ? { ...state, sources: mergeResources(state.sources, sources, event.time) } : state;
  }
  if (event.seq < state.inheritedEventCount) return state;
  if (event.type === 'assistant/message' && event.surfaceOp === 'append') {
    const text = (data.message?.content ?? data.content ?? []).filter(block => block.type === 'text').map(block => block.text).join(' ').trim();
    return text ? { ...state, activity: text.slice(0, textBoundary(text, Math.min(text.length, 240))) } : state;
  }
  if (event.type === 'step/start') return { ...state, activity: '正在处理' };
  if (event.type === 'tool/call') {
    const labels = { read: '读取文件', write: '写入文件', edit: '编辑文件', bash: '运行命令', workflow: '执行工作流', send_message: '发送消息', team_send_message: '发送消息' };
    state = { ...state, activity: Object.hasOwn(labels, data.name) ? labels[data.name] : `使用 ${data.name}` };
    const path = resolveFilePath(directoryAt(state.directories), mutationPath(data.name, data.arguments));
    return path ? { ...state, calls: { ...state.calls, [data.callId]: path } } : state;
  }
  if (event.type === 'tool/result' && event.surfaceOp === 'append') {
    if (!data.message?.isError) {
      const files = (data.message?.content ?? []).filter(block => block.type === 'file' && block.attachment?.attachmentId)
        .map(({ attachment }) => ({ id: 'delivery:' + JSON.stringify([attachment.attachmentId, attachment.name]), kind: 'file', file: attachment, label: attachment.name }));
      if (files.length) state = { ...state, outputs: mergeResources(state.outputs, files, event.time) };
    }
    const id = data.message?.source?.callId ?? data.message?.toolCallId, argumentPath = typeof id === 'string' && Object.hasOwn(state.calls, id) ? state.calls[id] : undefined;
    if (!argumentPath) return state;
    const calls = { ...state.calls }; delete calls[id];
    if (data.message.isError) return { ...state, calls };
    const path = data.meta && Object.hasOwn(data.meta, 'path') ? typeof data.meta.path === 'string' && absolute(data.meta.path) ? data.meta.path : absolute(argumentPath) ? argumentPath : null : argumentPath;
    return { ...state, calls, outputs: path ? mergeResources(state.outputs, [{ id: path, path, label: path.split(/[\\/]/).at(-1) }], event.time) : state.outputs };
  }
  if (event.type === 'deliverables/presented') {
    const files = (data.files ?? []).filter(file => pathValue(file.path)).map(file => {
      const path = resolveFilePath(directoryAt(state.directories), file.path);
      return { ...file, path, id: path, label: file.title || path.split(/[\\/]/).at(-1) };
    });
    return files.length ? { ...state, outputs: mergeResources(state.outputs, files, event.time) } : state;
  }
  if (event.type === 'turn/end') {
    state = { ...state, outcome: data.reason?.kind ?? null };
    if (Object.keys(state.calls).length) state = { ...state, calls: {} };
    // Background runs belong to Jobs, not to their initiating turn. Only the
    // run's own settlement can change its outcome or its members' outcomes.
  }
  if (event.type === 'tool-workflow/run-start') return { ...state, workflows: [...state.workflows, { id: data.runId, anchorSeq: event.seq, turn: state.turn, data: { name: data.name, status: 'running', phases: [], updatedAt: event.time } }] };
  if (event.type.startsWith('tool-workflow/')) {
    const index = state.workflows.findIndex(run => run.id === data.runId);
    if (index < 0) return state;
    const workflows = [...state.workflows], old = workflows[index], value = { ...old.data };
    if (event.type === 'tool-workflow/agent-start') {
      // Match the native panel's identity: absent and explicitly empty are
      // distinct phases, including when a saved projection is read cold.
      const name = data.phase ?? null, key = name === null ? 'missing' : `value:${name.length}:${name}`;
      const phases = value.phases = old.data.phases.slice();
      const index = phases.findIndex(phase => phase.key === key);
      const phase = phases[index] ?? { key, phase: name, members: [] };
      phases[index < 0 ? phases.length : index] = { ...phase, members: [...phase.members,
        { seq: data.seq, childId: data.childId, label: data.label, status: 'running' }] };
    } else if (event.type === 'tool-workflow/agent-end') {
      value.phases = old.data.phases.map(phase => {
        const index = phase.members.findIndex(member => member.seq === data.seq);
        if (index < 0) return phase;
        const members = phase.members.slice();
        members[index] = { ...members[index], status: data.outcome };
        return { ...phase, members };
      });
    } else if (event.type === 'tool-workflow/run-end') {
      value.updatedAt = event.time;
      value.status = data.stopReason === 'error' || data.failures?.length ? 'failed' : data.stopReason;
      if (data.failures?.length) value.failures = data.failures;
    } else return state;
    workflows[index] = { ...old, data: value };
    return { ...state, workflows };
  }
  return state;
}
export function installOverviewProjection(ctx) {
  const view = z.object({ createdAt: z.number().optional(), sources: z.array(z.any()), outputs: z.array(z.any()), workflows: z.array(z.any()),
    directories: z.array(z.object({ seq: z.number().int(), cwd: z.string() })), activity: z.string().optional(), outcome: z.string().nullable().optional() });
  const schema = view.extend({ inheritedEventCount: z.number(), turn: z.number().optional(), calls: z.record(z.string(), z.string()) });
  ctx.sessionProjections.register({ key: 'omdOverview', stateVersion: 7, stateSchema: schema,
    init: (header, inheritedEventCount) => ({ inheritedEventCount, createdAt: header.createdAt, sources: [], outputs: [], workflows: [], calls: {},
      directories: header.cwd ? [{ seq: -1, cwd: header.cwd }] : [] }), apply: foldOverview,
    wire: { viewSchema: view, view: ({ createdAt, sources, outputs, workflows, directories, activity, outcome }) => ({ createdAt, sources, outputs, workflows, directories, ...(activity ? { activity } : {}), ...(outcome !== undefined ? { outcome } : {}) }) },
  });
}
