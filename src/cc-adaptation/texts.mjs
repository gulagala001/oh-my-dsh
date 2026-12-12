import { PERSONALITY_SCOPE, personalityGuidance } from '../../plugins/persona/src/shared/prompt.mjs';
export { PERSONALITY_SCOPE, personalityGuidance } from '../../plugins/persona/src/shared/prompt.mjs';
import { readFileSync } from 'node:fs';
import { DEFAULT_IDENTITY } from './identity.mjs';
import { PERSONALITY_FIELDS } from './personality.mjs';

const prompts = new Map();
const root = new URL('./prompts/', import.meta.url);
/** Only bundle-owned relative Markdown paths; no user paths or template evaluation. */
export function promptText(path) {
  if (typeof path !== 'string' || !/^[a-zA-Z0-9_./-]+\.md$/.test(path)
      || path.startsWith('/') || path.split('/').includes('..')) {
    throw new Error('Invalid prompt module path.');
  }
  if (!prompts.has(path)) prompts.set(path, readFileSync(new URL(path, root), 'utf8').trim());
  return prompts.get(path);
}
export const MAIN_FILES = Object.freeze(["main/01-identity.md", "main/02-harness.md", "main/03-code-style.md", "main/04-actions-and-results.md", "main/05-context-management.md", "main/06-delivering-work.md", "main/07-corrections.md", "main/08-verification.md"]);
const inserts = { 'main/01-identity.md': 'style', 'main/06-delivering-work.md': 'presentation', 'main/07-corrections.md': 'communication' };
const mainParts = MAIN_FILES.map(file => ({ file, text: promptText(file), key: inserts[file] }));

export function ptcGuidance(computerUse, load = promptText) {
  const text = load('runtime/ptc-guidance.md');
  return computerUse ? text : text.replace(' Computer Use JavaScript and persistent bindings belong inside computer_use, separate from the outer program.', '');
}

export function buildMainPrompt(identity = DEFAULT_IDENTITY, {
  toolMode = 'native', personalityModules, computerUse = true, fileReferences = false,
} = {}) {
  let hasPersonality = Boolean(identity.trim());
  const parts = [];
  // Adapt only the shipped text. User modules may quote an identical
  // sentence, including literal tool syntax and file references.
  for (const { file, text, key } of mainParts) {
    let part = text;
    if (file === 'main/01-identity.md' && !computerUse) part = part.replace('Use the available computer-use tools for tasks involving browsers and desktop applications. ', '');
    if (file === 'main/02-harness.md') {
      if (fileReferences) part = part.replace('\n - Reference code as `file_path:line_number`.', '');
      if (toolMode === 'ptc') part = part.replace('Independent tool calls can run in parallel in one response.',
        'In `run_code`, run independent reads concurrently and await dependent calls in order.');
    }
    parts.push(part);
    if (key && personalityModules) {
      const guidance = personalityGuidance(key, personalityModules[key] ?? PERSONALITY_FIELDS.find(field => field.key === key).defaultText);
      if (guidance) { parts.push(guidance); hasPersonality = true; }
    }
  }
  if (toolMode !== 'native') parts.push(ptcGuidance(computerUse));
  return [identity.trim(), hasPersonality ? PERSONALITY_SCOPE : '', ...parts].filter(Boolean).join('\n\n');
}
export const mainPrompt = buildMainPrompt();
