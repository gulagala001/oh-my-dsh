// Presentation only: identities, membership and outcomes remain host-owned.
export const AGENTS_KIND = 'omd-agents';
export const JOBS_KIND = 'omd-jobs';
export const SOURCES_KIND = 'omd-sources';
export const OUTPUTS_KIND = 'omd-outputs';
export function whaleColor(id) {
  let hash = 2166136261;
  for (const char of String(id)) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return `hsl(${(hash >>> 0) % 360} 53% 57%)`;
}
export function childAddress(child) {
  if (child.mode === 'external') return null;
  return `dsh-resource://subagentchat/session/${encodeURIComponent(child.id)}?${new URLSearchParams({ parent: child.parentId, mode: child.mode ?? 'unknown' })}`;
}
// Native projection stores already arbitrate sequenced frames and cached hints.
// An empty replacement is authoritative too; never refill it from an older row.
export const projection = (state, id) => state.projectionsBySession?.[id]?.values ?? state.byId?.[id]?.projectionValues ?? {};
function turnStatus(outcome) {
  if (!outcome) return null;
  if (outcome === 'completed') return 'completed';
  if (outcome === 'aborted') return 'cancelled';
  return outcome === 'error' ? 'failed' : 'interrupted';
}
export function collectAgents(rootId, state, statuses) {
  const rows = [], seen = new Set([rootId]), parents = [], teams = [], discoveredWorkflows = new Map();
  function frame(parentId, depth, inherited) {
    parents.push(parentId);
    const values = projection(state, parentId), team = values.agentTeam;
    const workflowMembers = new Map();
    for (const stored of values.omdOverview?.workflows ?? []) {
      const node = { ...stored, ownerId: parentId };
      // Run identifiers are scoped to the owning session. An imported fork
      // can retain the original run id while presenting its own members.
      node.groupId = JSON.stringify([parentId, node.id]);
      discoveredWorkflows.set(node.groupId, node);
      for (const phase of node.data.phases ?? []) for (const member of phase.members ?? []) if (member.childId) workflowMembers.set(member.childId, { node, phase, member });
    }
    if (team?.enabled && (team.tasks?.length || team.failure)) teams.push({ id: parentId, team });
    const members = new Map((team?.members ?? []).filter(m => m.role !== 'lead').map(m => [m.id, m]));
    const catalog = new Map((values.subagentCatalog ?? []).map(child => [child.id, child]));
    for (const member of members.values()) if (!catalog.has(member.id)) catalog.set(member.id, { id: member.id, label: member.name, mode: member.phase === 'active' ? 'continuable' : 'unknown' });
    return { parentId, depth, inherited, team, workflowMembers, members, children: catalog.values() };
  }
  // Preserve depth-first catalog order without consuming the JS call stack.
  const stack = [frame(rootId, 0, { kind: 'ordinary', id: rootId, label: '普通子代理' })];
  const active = [];
  let completed = 0;
  while (stack.length) {
    const { children, parentId, depth, inherited, team, members, workflowMembers } = stack.at(-1);
    const { done, value: child } = children.next();
    if (done) { stack.pop(); continue; }
    if (!child?.id || seen.has(child.id)) continue;
    seen.add(child.id);
    const member = members.get(child.id), workflow = workflowMembers.get(child.id), summary = state.byId?.[child.id];
    const childValues = projection(state, child.id), timing = childValues.subagentTiming;
    const mode = childValues.subagent?.mode ?? child.mode;
    const running = statuses?.get(child.id)?.running ?? summary?.running ?? false;
    const outcome = childValues.omdOverview?.outcome;
    const currentStatus = turnStatus(outcome);
    const status = member?.phase === 'provisioning' ? 'provisioning' : member?.phase === 'failed' ? 'failed'
      : running ? 'running' : currentStatus ?? (workflow && ['failed', 'cancelled', 'interrupted'].includes(workflow.member.status) ? workflow.member.status
      : timing?.lastTurnCompleted === true ? 'completed' : timing?.lastTurnCompleted === false ? 'interrupted' : mode === 'external' ? 'external' : 'idle');
    const group = member || team?.enabled && !workflow ? { kind: 'team', id: parentId, label: 'Agent Team' }
      : workflow ? { kind: 'workflow', id: workflow.node.groupId, label: workflow.node.data.name, phase: workflow.phase.phase } : inherited;
    const row = { ...child, parentId, depth, mode,
      label: member?.name || workflow?.member.label?.trim() || childValues.subagent?.label || child.label || child.name || summary?.title || child.id,
      group, status, timing, model: childValues.modelSelection?.lastUsed, preview: childValues.omdOverview?.activity || summary?.title,
      error: member?.error, available: member?.phase !== 'provisioning' && member?.phase !== 'failed', color: whaleColor(child.id) };
    rows.push(row);
    if (status === 'running' || status === 'provisioning') active.push(row);
    if (status === 'completed') completed++;
    if (mode !== 'external' && row.available) stack.push(frame(child.id, depth + 1, group));
  }
  const projectionIssues = parents.flatMap(id => {
    const snapshot = state.projectionsBySession?.[id], phase = snapshot?.state ?? 'idle';
    if (phase === 'ready' && snapshot.values?.omdOverview) return [];
    return [{ id, state: phase, error: snapshot?.error?.message }];
  });
  return { rows, parents, teams, projectionIssues, workflows: [...discoveredWorkflows.values()],
    active, completed };
}

// A run belongs to its owning session, not just its run id. The native panel
// owns sorting, status glyphs, folding, and the running count in the header.
export function workflowActivity(read, subscribe) {
  const status = { running: 'running', completed: 'done', cancelled: 'canceled', failed: 'failed', error: 'failed' };
  return {
    id: 'omd-workflows', order: 500, title: () => '工作流',
    observe(sessionId) {
      let previous, snapshot = [];
      return { subscribe, getSnapshot() {
        const workflows = read(sessionId)?.workflows;
        if (previous !== workflows) {
          previous = workflows;
          snapshot = (workflows ?? []).toReversed().map(({ groupId, id, data }) => ({
            id: groupId, text: data.name || id, status: status[data.status] ?? 'inactive',
            time: data.updatedAt ?? null,
            action: { kind: 'expand' },
          }));
        }
        return snapshot;
      } };
    },
  };
}
