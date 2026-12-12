// These examples are checked against the actual registration and the same
// operation schemas used during execution. IDs in subsequent calls come from
// the preceding result. Listing the guide never executes a tool.
export const toolExamples = {
  tool_find: [{ query: 'workflow' }, { query: '', limit: 4 }],
  context_view: [
    { file: 'README.md', view: 'outline' }, { file: 'README.md', view: 'raw' },
    { files: ['package.json', 'README.md'], view: 'raw' },
    { file: 'README.md', view: 'query', query: 'DSH', maxChars: 4096 },
  ],
  code_search: [{ paths: ['src/tasks.mjs'], language: 'javascript', pattern: 'checkedTool($$$ARGS)', limit: 10 }],
  recall: [{}, { search: 'original', query: 'README' }, { search: 'evidence', query: 'README' }, { memory: 'session' }],
  runtime_status: [{}],
  todo_write: [
    { op: 'view' }, { op: 'transcript' },
    { op: 'excerpt', from: '更新', to: '说明', tasks: [{ title: '更新安装说明', anchor: { from: '更新', to: '说明' } }] },
    { op: 'add', tasks: [{ title: '核对安装步骤', anchor: { excerpt: 'E1', from: '安装', to: '说明' } }] },
    { op: 'edit', tasks: [{ id: 'T2', title: '验证安装步骤' }] },
    { op: 'check', updates: [{ id: 'T1', done: true }] },
    { op: 'remove', ids: ['T2'] },
    { op: 'pause_turn', reason: '用户明确要求暂停，等待用户恢复任务。' },
  ],
  verify_link: [
    { op: 'view' }, { op: 'link', links: [{ task: 'T1', kind: 'test', path: 'test/task-sdk-schema.test.mjs' }] },
    { op: 'run', tasks: ['T1'] }, { op: 'unlink', ids: ['L1'] },
  ],
};

function python(value) {
  if (Array.isArray(value)) return '[' + value.map(python).join(', ') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).map(([key, v]) => JSON.stringify(key) + ': ' + python(v)).join(', ') + '}';
  if (value == null) return 'None';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  return JSON.stringify(value);
}

export function toolGuide({ name, description, parameters, output }) {
  const examples = toolExamples[name].map(args => ({
    native: { name, arguments: args },
    typescript: `await tools.${name}(${JSON.stringify(args)})`,
    python: `await tools.${name}(${python(args)})`,
  }));
  return { name, description, parameters, output: output.schema, examples };
}

export function printGuide(tools, args) {
  const names = args.filter(value => value !== '--json');
  const list = tools.filter(tool => !names.length || names.includes(tool.name)).map(toolGuide);
  if (names.some(name => !tools.some(tool => tool.name === name))) throw Error('请选择 ' + tools.map(tool => tool.name).join('、'));
  const usage = '仅展示契约，不会执行调用。工具是否可用取决于会话和权限。任务示例假设用户说“更新安装说明”，实际调用需替换原文、路径和返回的 ID。';
  if (args.includes('--json')) console.log(JSON.stringify({ usage, tools: list }, null, 2));
  else {
    console.log(usage);
    for (const tool of list) {
      console.log('\n' + tool.name + ' · ' + tool.output.type + '\n' + tool.description);
      for (const example of names.length ? tool.examples : tool.examples.slice(0, 1)) {
        console.log('  Native      ' + JSON.stringify(example.native));
        console.log('  TypeScript  ' + example.typescript);
        console.log('  Python      ' + example.python);
      }
    }
  }
}
