import { reviewedNativeClients } from './prepare-host-sdk.mjs';
// Preserve the host's rows, menus, search, directory flow and ordering owner.
// Expose its render seats so OMD can arrange three sections without forking data.
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parse } from 'acorn';
import { hostClientSource, replaceExactly, ownClientStyles, clientRegistration, walkAst } from './host-build-contracts.mjs';
const root = new URL('../', import.meta.url), name = '@deepseek-ai/dsh-client-ui-workspace';
let { source, version } = await hostClientSource(root, name);
const hash = createHash('sha256').update(source).digest('hex');
if (!reviewedNativeClients.has(version) || hash !== '229b22697f611468b1bc5bb10aff187b3b8bbce63c96fcb0f9cb7cde9e1e1cac') throw Error('Unreviewed native workspace browser');
const functions = new Map();
walkAst(parse(source, {ecmaVersion:'latest',sourceType:'script'}), node => {if(node.type==='FunctionDeclaration'&&node.id) {if(functions.has(node.id.name)) throw Error('Duplicate native function');functions.set(node.id.name,node);}});
const edits = [], replaceNode = (node, value) => edits.push({start:node.start,end:node.end,value});
const body = functions.get('WorkspaceBrowser'), result = body.body.body.at(-1);
if (result.type !== 'ReturnStatement') throw Error('Native workspace return changed');
const calls = new Map();
walkAst(result.argument, node => {if(node.type==='CallExpression'&&['FlatList','SessionTree'].includes(node.arguments[0]?.name)) {if(calls.has(node.arguments[0].name)) throw Error('Native seat duplicated');calls.set(node.arguments[0].name,node);}});
if(calls.size!==2)throw Error('Native workspace seats changed');
replaceNode(result, `const omdElement=${source.slice(result.argument.start,result.argument.end)};
return omdRender ? omdRender(omdElement, {
  wide,list,rowState,groupBy,orderBy,orderedWorkspaces,orderedFlatSessionIds,saveSessionOrder,
  recentSessionIds:pinCurrentBlank(orderByRecency(flatMemberIds,list.byId),currentBlank),
  searchExpanded,normalizedQuery,requestSearch,focusSearch,startSession,
  currentSessionId:mainSessionId,revealSessionId,
  renderTree:overrides=>react.cloneElement(${source.slice(calls.get('SessionTree').start,calls.get('SessionTree').end)},overrides),
  renderFlat:overrides=>react.cloneElement(${source.slice(calls.get('FlatList').start,calls.get('FlatList').end)},overrides)
}) : omdElement;`);
// These are presentation-only projections. Stored workspace membership and
// complete order accounts remain untouched in WorkspaceBrowser above.
const derive = functions.get('deriveGroups'), groupsReturn = derive.body.body.at(-1);
if(groupsReturn.argument.name!=='groups')throw Error('Native group derivation changed');
replaceNode(groupsReturn, 'return groups.filter(group=>group.workspaceId!==undefined).map(group=>({...group,sessions:group.sessions.filter(row=>!row.pinned)}));');
const flat = functions.get('FlatList');
walkAst(flat, node => {if(node.type==='CallExpression'&&node.arguments[0]?.name==='SessionNodeItem') {const drag=node.arguments[1].properties.find(p=>p.key.name==='drag');if(!drag)throw Error('Native row drag missing');replaceNode(drag.value, `omdAllowReorder===false?undefined:(${source.slice(drag.value.start,drag.value.end)})`);}});
const options = functions.get('ViewOptionsMenu');
let menus=0;
walkAst(options, node=>{if(node.type==='Property'&&node.key?.name==='items'&&node.value.type==='ArrayExpression'){menus++;replaceNode(node.value,`(${source.slice(node.value.start,node.value.end)}).filter(item=>!omdSection || (item.id!=='flat' && (omdSection==='workspaces' || !['group-by','workspace','workspace-tree','order-by-separator'].includes(item.id)) && (omdSection!=='recent' || !['order-by','manual','updated','archived-filter-separator'].includes(item.id))))`);}});
if(menus!==1)throw Error('Native view options changed');
for(const edit of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,edit.start)+edit.value+source.slice(edit.end);
source=replaceExactly(source,'function WorkspaceBrowser({','function WorkspaceBrowser({omdRender,','workspace section renderer');
source=replaceExactly(source,'function FlatList({','function FlatList({omdAllowReorder,','flat row ordering');
source=replaceExactly(source,'function ViewOptionsMenu({','function ViewOptionsMenu({omdSection,','section view options');
source=replaceExactly(source,'exports.apply=apply;','exports.WorkspaceBrowser=WorkspaceBrowser;exports.styles=WorkspaceBrowser_module_css_default;exports.ViewOptionsMenu=ViewOptionsMenu;exports.visibleSessionIds=visibleSessionIds;exports.apply=apply;','workspace exports');
// RC1 distinguishes failed unread turns and keeps the unread reminder
// alongside live activity. Both the tree and search build their own rows.
for (const field of ['pinned', 'archived']) {
  const prefix = 'completed:status?.completionUnread===true,';
  source = replaceExactly(source, prefix + field + ':', prefix + 'failed:status?.completionFailed===true,' + field + ':', 'unread outcome ' + field);
}
source = replaceExactly(source, 'if(pending!==void 0)return subagents===void 0?[pending]:[pending,subagents];',
  'const unread=node.completed&&!node.archived?[node.failed?{state:`error`,label:t(`status.failed`)}:{state:`done`,label:t(`status.completed`)}]:[];' +
  'if(pending!==void 0)return subagents===void 0?[pending,...unread]:[pending,subagents,...unread];', 'pending unread status');
source = replaceExactly(source, 'return subagents===void 0?[primary]:[primary,subagents]', 'return subagents===void 0?[primary,...unread]:[primary,subagents,...unread]', 'running unread status');
source = replaceExactly(source, 'if(subagents!==void 0)return[subagents];if(node.completed)return[{state:`done`,label:t(`status.completed`)}];',
  'if(subagents!==void 0)return[subagents,...unread];if(unread.length)return unread;', 'settled unread status');
// Context menus switched from target identity to per-row opener identity.
// A pinned/recent row and its workspace copy must not both light up.
for (const kind of ['workspace', 'session']) {
  const selector = kind === 'workspace' ? 'workspaceId===row.workspaceId' : 'sessionId===node.id';
  const target = 'target=>target?.kind===`'+kind+'`&&target.value.'+selector;
  source = replaceExactly(source, 'const menuOpen=useContextMenuTarget('+target+')',
    'const menuOpener=(0,react.useId)();const menuOpen=useContextMenuTarget('+target+',menuOpener)', kind+' opener');
  const button = 'renderFactorySlot(`contextMenu.button`,{target:{kind:`'+kind+'`';
  source = replaceExactly(source, button, button.replace('{target:', '{size:"row",opener:menuOpener,target:'), kind+' button');
}
source = replaceExactly(source, 'displayTitle:label}}),draggable:', 'displayTitle:label}},void 0,menuOpener),draggable:', 'workspace trigger');
source = replaceExactly(source, 'onOpen(node.id)}}),onPointerEnter:', 'onOpen(node.id)}},menuOpener),onPointerEnter:', 'session trigger');
source=ownClientStyles(source,{moduleId:name,owner:'oh-my-dsh',namespace:'oh-my-dsh/sidebar',count:3});
await mkdir(new URL('lib/host/',root),{recursive:true});
await writeFile(new URL('lib/host/sidebar-native.factory.mjs',root),`// ${name} ${version}; upstream SHA-256 ${hash}\nexport function createSidebarNative(require){\n${clientRegistration(source,name)}\nreturn registration.factory(require); }\n`);
