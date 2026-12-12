// Native registry hosts already select the deployment's root. Earlier DSH
// hosts need a preset executor to present the projected descriptions.
import * as toolSdk from '@deepseek-ai/dsh-tools';
const legacy = toolSdk.ToolsService?.prototype.setRoot ? null : await import('@deepseek-ai/dsh-tool-executor-native');
import { setPresentedExecutor } from './host/prompt-provider.mjs';
import { projectToolDeclarations } from './cc-adaptation/adapter.mjs';
export const inject = ['tools', 'systemPrompt', 'omd'];
export function apply(ctx) {
  if (!legacy) return;
  setPresentedExecutor(ctx, new legacy.NativeToolExecutor(ctx), (model, definitions, context) => projectToolDeclarations(ctx, model, definitions, context));
}
