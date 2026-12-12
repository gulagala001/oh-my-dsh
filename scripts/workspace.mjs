import { buildVersion } from './host-targets.mjs';
// Repository names are also the source of truth for cross-repository checks.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const repositories = {
  'deepseek-workbench': '网页工作台、DeepSeek 网页聊天',
  'dsh-btw-plugin': 'BTW 侧问、通知',
  'dsh-extensions': '扩展管理、技能、命令与 MCP',
  'dsh-persona-plugin': '人格、偏好与权限预设',
  'dsh-response-id-reuse': 'Responses 续接与重试',
  'dsh-theme-plugin': '独立主题，外观源在 oh-my-dsh/src/client/skins',
  'dsh-unharnessed': 'Unharnessed、Python、Shell 与通知',
  iui: '交互式界面和组件渲染',
  omaa: '独立智能体预设、工作流、Git 审查',
  opencu: '电脑操作、浏览器、批注与交付',
  rewind: '会话回退与恢复',
  workflow: '工作流、后台任务与子代理预算',
};
export const siblingRepos = Object.freeze(Object.keys(repositories));

const domains = [
  ['runtime', '启动、宿主兼容、服务生命周期', 'src/index.mjs', 'src/runtime.mjs', 'startup|lifecycle|host-|component|availability'],
  ['context', '上下文压缩、原文搜索、recall', 'src/context/pipeline.mjs', 'src/context/recall.mjs', 'context|compact|bc-'],
  ['dream', '记忆、来源、迁移和配额', 'src/dream/service.mjs', 'src/dream/store.mjs', 'dream|migration'],
  ['tools', '工具目录、tool_find、context_view、code_search、证据', 'src/result-reduction/catalog.mjs', 'src/result-reduction/views.mjs', 'tool-|reduction|evidence|document-|codegraph'],
  ['tasks', '任务、todo_write、verify_link、预算', 'src/tasks.mjs', 'src/todolist.mjs', 'task|todo'],
  ['monitor', '监控、用量、计量 metering、价格', 'src/monitor-api.mjs', 'src/monitor-ledger.mjs', 'monitor|metering|image-budget'],
  ['prompt', '提示词、工具说明、模型和 Ultra', 'src/cc-adaptation/adapter.mjs', 'src/cc-adaptation/prompts', 'prompt|model-|ultra|reasoning'],
  ['client', '客户端、侧栏、设置和外观', 'src/client/index.jsx', 'src/client/skins', 'sidebar|overview|settings|glyph|projectless'],
  ['delivery', '版本、更新、构建与打包', 'src/version.mjs', 'scripts/build.mjs', 'update|release-|package|build-|workspace'],
];

export function workspaceGuide(query = '') {
  const match = values => values.join(' ').toLowerCase().includes(query.trim().toLowerCase());
  const files = (existsSync(resolve(root, 'test')) ? readdirSync(resolve(root, 'test')) : []).filter(name => name.endsWith('.test.mjs')).sort();
  const areas = domains.filter(row => match(row)).map(([id, purpose, entry, related, pattern]) => ({
    id, purpose, entry, related, tests: files.filter(file => new RegExp(pattern).test(file)).map(name => 'test/' + name),
  }));
  const projects = siblingRepos.filter(name => match([name, repositories[name]])).map(name => {
    const file = resolve(root, '..', name, 'package.json');
    const pkg = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    return { name, purpose: repositories[name], present: Boolean(pkg), host: pkg?.engines?.dsh, build: pkg && buildVersion(pkg), test: pkg?.scripts?.test };
  });
  return { areas, projects };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), query = args.filter(a => a !== '--json').join(' ');
  const guide = workspaceGuide(query);
  if (args.includes('--json')) console.log(JSON.stringify(guide, null, 2));
  else {
    console.log('OMD 主包 · 在 oh-my-dsh 运行，按关键词查看相关测试。');
    for (const { id, purpose, entry, related, tests } of guide.areas) {
      console.log(`${id}  ${purpose}  ${entry} · ${related}`);
      if (query) console.log('  ' + tests.join('  '));
    }
    for (const { name, purpose, present, host, build } of guide.projects)
      console.log(`../${name}  ${purpose}  ${present ? '构建 ' + (build ?? '待核对') + ' · 运行 ' + (host ?? '未限定') : '未检出'}`);
    if (!guide.areas.length && !guide.projects.length) console.log('没有匹配项。用 npm run guide 查看全部入口。');
  }
}
