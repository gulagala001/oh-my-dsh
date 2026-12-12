import { rangeMembership } from '../boundary.mjs';

export const visibilityIndex = state => ({ contains: rangeMembership(state.hiddenRanges), turns: new Set(state.hiddenTurns) });

// anchorSeq is a render position, not necessarily the durable source seq:
// request prompts and process controls may sit just before their step/turn.
export function hiddenNode(node, state, index = visibilityIndex(state)) {
  if (!node) return false;
  const { contains, turns } = index, location = node.location;
  if (contains(node.data?.seq) || contains(node.anchorSeq)) return true;
  if (location?.kind !== 'turn' && location?.kind !== 'step') return false;
  return turns.has(location.turn?.turn)
    || location.kind === 'step' && contains(location.step?.start?.seq);
}

export function visibleGroup(group, nodes, state, index = visibilityIndex(state)) {
  if (!group) return group;
  const members = group.members.filter(member => !hiddenNode(nodes.get(member.key), state, index));
  return members.length === group.members.length ? group : members.length ? { ...group, members } : undefined;
}

// Projections arrive independently. Preserve missing values until the host
// has hydrated them and share the same hidden-turn set as the outline.
export function projectionAdapter(useProjection, state) {
  const cache = new Map(), hidden = new Set(state.hiddenTurns);
  return key => {
    const input = useProjection(key), old = cache.get(key);
    if (old && old.input === input) return old.output;
    let output = input;
    if (key === 'turnOutline' && Array.isArray(input) && hidden.size) {
      output = input.filter(item => !hidden.has(item.turn));
    } else if (key === 'sessionStats' && input) {
      if (hidden.size && Number.isFinite(input.turns)) output = { ...input, turns: Math.max(0, input.turns - hidden.size) };
      if (state.hiddenSteps > 0 && Number.isFinite(input.steps)) output = { ...output, steps: Math.max(0, input.steps - state.hiddenSteps) };
    }
    cache.set(key, { input, output });
    return output;
  };
}
