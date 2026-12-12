// Native function APIs need an object root. Derive their operation enums and
// the stricter per-call schema from one table so all SDKs use the same keys.
function contract(properties, operations) {
  const op = { type: 'string', enum: Object.keys(operations) };
  const parameters = { type: 'object', properties: { op, ...properties }, required: ['op'] };
  const variants = new Map();
  for (const [name, { required = [], items }] of Object.entries(operations)) {
    const fields = items ? { ...parameters.properties, tasks: { ...properties.tasks, items } } : parameters.properties;
    variants.set(name, { type: 'object', properties: fields, required: ['op', ...required] });
  }
  return { parameters, schemaFor: args => variants.get(args?.op) ?? parameters };
}

const quote = { type: 'object', required: ['from', 'to'], properties: {
  excerpt: { type: 'string', description: 'Existing excerpt ID for add/edit if the quotes are ambiguous.' },
  from: { type: 'string', description: 'Opening words inside the excerpt.' },
  to: { type: 'string', description: 'Closing words inside the same excerpt.' },
} };
const task = { type: 'object', properties: {
  id: { type: 'string', description: 'Existing task ID for edit only.' },
  title: { type: 'string', description: 'One-line requirement for excerpt/add. Omit on edit to keep the title.' },
  anchor: { oneOf: [quote, { type: 'null' }], description: 'Required on excerpt/add. For a title-only edit, omit or pass null.' },
} };
const anchored = { ...task, properties: { ...task.properties, anchor: quote }, required: ['title', 'anchor'] };
const ids = { type: 'array', items: { type: 'string' } };
export const todoContract = contract({
  reason: { type: 'string', description: 'For pause_turn, specify the blocker or stop request and what would let work resume.' },
  from: { type: 'string', description: 'For excerpt, copy the opening words of the block, verbatim.' },
  to: { type: 'string', description: 'For excerpt, copy the closing words of the same block, verbatim.' },
  msg: { type: 'integer', description: 'Transcript message number when several user messages contain the excerpt.' },
  tasks: { type: 'array', items: task, description: 'Provide one or more tasks for excerpt, add or edit.' },
  ids: { ...ids, description: 'Task IDs to remove.' },
  updates: { type: 'array', description: 'Required for check.', items: {
    type: 'object', properties: { id: { type: 'string' }, done: { type: 'boolean' } },
    required: ['id', 'done'], additionalProperties: false,
  } },
}, {
  excerpt: { required: ['from', 'to', 'tasks'], items: anchored },
  add: { required: ['tasks'], items: anchored },
  edit: { required: ['tasks'], items: { ...task, required: ['id'] } },
  remove: { required: ['ids'] },
  check: { required: ['updates'] },
  view: {}, transcript: {},
  pause_turn: { required: ['reason'] },
});

const link = { type: 'object', required: ['task', 'kind'], properties: {
  task: { type: 'string', description: 'Use a task ID from todo_write such as T1. Each link belongs to exactly one task.' },
  kind: { type: 'string', enum: ['test', 'text'] },
  path: { type: 'string', description: 'Test file relative to the session working directory, or an optional supporting file for text.' },
  note: { type: 'string', description: 'For text, name the observation and its concrete source.' },
  reason: { type: 'string', description: 'For text, explain why no stronger verification can run here.' },
  cmd: { type: 'string', description: 'Optional test command stored on link and executed on run. Uses PowerShell on Windows and bash elsewhere.' },
} };
export const verificationContract = contract({
  links: { type: 'array', items: link, description: 'Evidence to attach with link.' },
  tasks: { ...ids, description: 'Limit run to these task IDs. Omit to run all linked tests.' },
  ids: { ...ids, description: 'Link IDs to withdraw with unlink.' },
}, { link: { required: ['links'] }, run: {}, unlink: { required: ['ids'] }, view: {} });
