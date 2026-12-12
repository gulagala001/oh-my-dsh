import { toolLookup, toolView } from '../host/tool-view.mjs';
import { estimateText, estimateToolsTokens } from '../metering/estimate.mjs';
import { checkedTool } from '../tool-contract.mjs';
import { hash } from './evidence.mjs';

const loaded = new WeakMap();
const codeEntries = new Set(['mcp__codegraph__codegraph_explore', 'mcp__codegraph__codegraph_search', 'mcp__codegraph__codegraph_files']);
const occasional = new Set(['workflow', 'ralph', 'image_generate', 'video_generate', 'x_search']);
const optional = name => /^mcp__/.test(name) && !codeEntries.has(name) || /^opencu_/.test(name) || occasional.has(name);
const chosen = agent => { if (!loaded.has(agent)) loaded.set(agent, new Map()); return loaded.get(agent); };
const guidance = {
  read: 'read for current file text',
  context_view: 'context_view for bounded views',
  code_search: 'code_search for AST patterns',
  recall: 'recall for saved history',
};
function contextGuide(tools) {
  const present = new Set(tools.map(t => t.name));
  const hints = Object.keys(guidance).filter(name => present.has(name)).map(name => guidance[name]);
  if (!hints.length) return '';
  const saved = present.has('context_view') || present.has('recall') || present.has('code_search');
  return '## Context tools\nUse ' + hints.join(', ') + '.' + (saved
    ? ' A rawRef is historical. Check current file contents before editing. Preserve continuation references for partial results.' : '');
}
export const CONTEXT_TOOL_GUIDE = contextGuide(Object.keys(guidance).map(name => ({ name })));

function discoveryNotice(hidden, sdk) {
  if (!hidden.length) return '';
  // Never spend the whole prompt listing a large service. Every omitted name
  // remains searchable and available in the paginated empty query.
  const examples = [];
  let remaining = 1024;
  for (const { name } of hidden) {
    remaining -= name.length + 2;
    if (remaining < 0) break;
    examples.push(name);
  }
  const list = examples.length ? ' Hidden names: ' + examples.join(', ') + '.' : '';
  const next = examples.length < hidden.length ? ' Pass nextOffset as offset to continue.' : '';
  const browser = hidden.some(tool => tool.name.startsWith('opencu_')) ? ' Low-level opencu_* tools are browser diagnostics.' : '';
  const browse = sdk ? 'inside `run_code` use `await tools.tool_find({"query":""})` and emit the needed results'
    : 'call `tool_find` with `{"query":""}`';
  return `${hidden.length} optional tools.${list} To browse, ${browse}.${next} For an MCP tool, search tool_find by its exact name or server. Tools already declared need no discovery. Use matches on the next step with unchanged permissions. Skills may register additional tools.${browser}`;
}

// Presentation is shared across modes. The host retains registry, permission,
// dispatch and cancellation ownership; discovery never grants execution access.
export function selectCatalog(ctx, hub, agent, schemas, resolveTool, sdk = false) {
  if (!agent || !hub.optimization?.enabled(agent.session) || !schemas.some(tool => tool.name === 'tool_find'))
    return { tools: schemas, hidden: [], notice: '' };
  const names = chosen(agent);
  if (names.size) {
    const current = resolveTool ?? toolLookup(ctx, agent);
    for (const [name, definition] of names) if (current(name) !== definition) names.delete(name);
  }
  const ultra = hub.ultracode?.view?.(agent.session, agent);
  const workflowActive = (ultra?.currentMode ?? ultra?.mode) === 'ultra' && (ultra?.currentSubmode ?? ultra?.submode) === 'workflow';
  const tools = [], hidden = [];
  for (const tool of schemas) {
    const visible = !optional(tool.name) || names.has(tool.name) || workflowActive && tool.name === 'workflow';
    (visible ? tools : hidden).push(tool);
  }
  return { tools, hidden, notice: discoveryNotice(hidden, sdk) };
}

export function rememberCatalog(hub, plan, sessionId) {
  const service = hub.optimization;
  if (!service || !plan.notice) return;
  const plans = service.catalogPlans ??= new Map();
  const signature = plan.sdk ? null : hash(plan.tools);
  const key = hash([sessionId, signature, plan.sdk, plan.extension, plan.notice]);
  plans.delete(key);
  plans.set(key, { ...plan, signature, sessionId });
  while (plans.size > 128) plans.delete(plans.keys().next().value);
}

// Section-aware hosts append every changed section to the session. Keep
// stable bindings in tools:sdk and replace one small optional interface pair.
// Only the recognized TypeScript runtime supports declaration merging.
function splitSdk(tools, render) {
  const core = [], extras = [];
  for (const tool of tools) (optional(tool.name) ? extras : core).push(tool);
  if (!extras.length || !core.some(tool => tool.name === 'tool_find')) return;
  const extra = render(extras);
  const start = extra.indexOf('\n\ninterface ToolArgsMap {');
  const end = extra.indexOf('\n\ntype ToolName = keyof ToolOutputMap\n', start);
  if (start < 0 || end < start || !extra.includes('```ts\n') || !extra.slice(start, end).includes('\n\ninterface ToolOutputMap {')) return;
  const sdk = render(core);
  if (!sdk.includes('\n\ntype ToolName = keyof ToolOutputMap\n')) return;
  const extension = '## Optional SDK bindings\nThese extend the current Tool SDK in `run_code`. Only the latest optional set applies.\n\n```ts\n'
    + extra.slice(start + 2, end) + '\n```';
  return { sdk, extension };
}

export function projectCatalogAssembly(assembly, { enabled, schemas, renderSdk, select, remember, incremental = false }) {
  if (!enabled) return assembly;
  const sdkSection = assembly.sections.find(s => s.name === 'tools:sdk' && s.text);
  const full = sdkSection ? schemas.filter(t => t.name !== 'run_code') : assembly.tools;
  let selection = select(full, !!sdkSection);
  const split = sdkSection && incremental && typeof renderSdk === 'function';
  let parts = split && splitSdk(selection.tools, renderSdk);
  if (selection.notice) {
    if (sdkSection && !parts) {
      if (typeof renderSdk !== 'function') throw Error('The active PTC SDK renderer is required for tool discovery');
      parts = { sdk: renderSdk(selection.tools) };
    }
    const before = sdkSection ? estimateText(sdkSection.text) : estimateToolsTokens({ tools: full });
    const after = (sdkSection ? estimateText(parts.sdk) + estimateText(parts.extension) : estimateToolsTokens({ tools: selection.tools })) + estimateText(selection.notice);
    if (after >= before) {
      selection = { tools: full, hidden: [], notice: '' };
      parts = split && splitSdk(full, renderSdk);
    }
  }
  const hidden = new Set(selection.hidden.map(t => t.name));
  const servers = schemas => {
    const names = new Set();
    for (const { name } of schemas) if (name.startsWith('mcp__')) {
      // Server names can contain "__". Preserve every prefix the old
      // startsWith comparison accepted, including overlapping names.
      for (let at = name.indexOf('__', 5); at >= 0; at = name.indexOf('__', at + 1)) names.add(name.slice(5, at));
    }
    return names;
  };
  const checkServers = hidden.size && assembly.sections.some(s => s.name.startsWith('mcp:'));
  const allServers = checkServers && servers(full), visibleServers = checkServers && servers(selection.tools);
  const sections = assembly.sections.filter(s => !['omd:context-tools', 'omd:tool-discovery'].includes(s.name)
    && (!s.name.startsWith('tool:') || !hidden.has(s.name.slice(5)))
    && (!checkServers || !s.name.startsWith('mcp:') || !allServers.has(s.name.slice(4)) || visibleServers.has(s.name.slice(4))));
  const guide = contextGuide(selection.tools);
  if (guide) sections.push({ name: 'omd:context-tools', order: 81, text: guide, interpolate: false });
  if (parts) {
    sections[sections.indexOf(sdkSection)] = { ...sdkSection, text: parts.sdk, interpolate: false };
    if (parts.extension) sections.push({ name: 'omd:optional-sdk', order: sdkSection.order ?? 88, text: parts.extension, interpolate: false });
  }
  let tools = assembly.tools;
  if (selection.notice) {
    sections.push({ name: 'omd:tool-discovery', order: 81, text: selection.notice, interpolate: false });
    if (sdkSection) remember?.({ ...parts, fullSdk: sdkSection.text, notice: selection.notice });
    else {
      tools = selection.tools;
      remember?.({ tools, fullTools: full, notice: selection.notice, sdk: null });
    }
  }
  return { ...assembly, tools, sections };
}
export function installCatalog(ctx, hub) {
  ctx.tools.register(checkedTool({ name: 'tool_find', description: 'Find optional tools by name or purpose. Parse the JSON text for tools and exact input/output schemas. Repeat the query with nextOffset as offset for more. Use matches on the next step in the same calling mode.',
    parameters: { type: 'object', additionalProperties: false, properties: {
      query: { type: 'string', description: 'Name or purpose, at most 256 characters; empty lists all optional tools.' },
      offset: { type: 'integer', description: 'Non-negative result offset, default 0.' },
      limit: { type: 'integer', description: '1–8 tools, default 4.' },
    }, required: ['query'] },
    output: { schema: { type: 'string' }, render: (_args, text) => [{ type: 'text', text }] },
    execute({ query, offset = 0, limit = 4 }, { agent }) {
      if (query.length > 256 || !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 8) throw Error('需要有效 query、offset 和 limit');
      const terms = [...new Set(query.toLowerCase().trim().split(/\s+/).filter(Boolean))];
      const tools = [];
      let available = 0, matched = 0;
      const view = toolView(ctx, agent, undefined, true);
      for (const tool of view.schemas) {
        if (!optional(tool.name)) continue;
        available++;
        if (terms.length) {
          const text = (tool.name + ' ' + (tool.description ?? '')).toLowerCase();
          if (!terms.every(term => text.includes(term))) continue;
        }
        if (matched++ < offset || tools.length === limit) continue;
        const definition = view.definition(tool.name);
        if (definition) chosen(agent).set(tool.name, definition);
        tools.push({ ...tool, output: definition?.output?.schema });
      }
      return JSON.stringify({ available, matched, tools, ...(offset + limit < matched ? { nextOffset: offset + limit } : {}) });
    },
  }));
}
