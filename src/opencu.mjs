import { scopeOf } from '@deepseek-ai/dsh-scope';
import { toolSchemas } from './host/tool-view.mjs';

// Presets consume the live registry. A reader must never keep a disabled
// enhancement alive or bootstrap an independent desktop provider.
export function acquireComputer() {
  return {
    async installTools(scope) {
      const visible = new Set(toolSchemas(scope, scopeOf(scope)).map(tool => tool.name));
      return ['computer_use', 'computer_use_reset'].filter(name => visible.has(name));
    },
  };
}
