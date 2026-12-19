import { registerAllPrompts } from './prompts/index.mjs';
import { registerAllResources } from './resources/index.mjs';
import { registerAllTools } from './tools/index.mjs';

export function registerCapabilities(server, deps = {}) {
  registerAllTools(server, deps);
  registerAllResources(server, deps);
  registerAllPrompts(server);
}
