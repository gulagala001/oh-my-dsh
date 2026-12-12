import { toolSchemas } from './host/tool-view.mjs';
import { scopeOf } from '@deepseek-ai/dsh-scope';
import { sessionPersonality } from './personality-session.mjs';
import { renderPersonality } from '../plugins/persona/src/shared/prompt.mjs';
import { apply as applyCodegraph } from './codegraph-agent.mjs';

export { omaaWorkflowComposition } from './host/workflow.mjs';

// Reuse the installed OMD runtime in the caller's preset scope. The preset
// keeps its own prompt, tools, and compaction; no OMD main-agent is mounted.
export async function installOmaaEnhancement(scope, computer) {
  const key = scopeOf(scope), before = new Set(toolSchemas(scope, key).map(tool => tool.name));
  await applyCodegraph(scope);
  const computerNames = await computer.installTools(scope);
  const names = toolSchemas(scope, key).map(tool => tool.name).filter(name => !before.has(name));
  // Return only names present in this scope's actual SDK view, including an
  // owned CodeGraph index that may shadow an already visible global tool.
  const visible = new Set(toolSchemas(scope, key).map(tool => tool.name));
  return [...new Set([...names, ...computerNames, ...(visible.has('codegraph_index') ? ['codegraph_index'] : [])])];
}

export const omaaIdentityPrompt = (hub, session) => hub.persona?.promptFor?.(session) ?? renderPersonality(sessionPersonality(hub, session).modules);
