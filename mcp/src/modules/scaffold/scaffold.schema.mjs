import { z } from 'zod';
import { ARTIFACT_NAME_REGEX } from '../artifact/artifact.schema.mjs';

export const scaffoldArtifactConfigSchema = {
  appDir: z
    .string()
    .describe('Target directory for the new artifact app (relative to workspace or absolute)'),
  name: z
    .string()
    .regex(ARTIFACT_NAME_REGEX)
    .describe('Module Federation artifact name (e.g., remote_orders)'),
  label: z.string().describe('Display name shown on the Dashboard'),
  exposedModule: z
    .string()
    .optional()
    .default('./App')
    .describe('Exposed module path (default: ./App)'),
  owner: z.string().optional().default('').describe('Owning team or author'),
  icon: z.string().optional().default('🧩').describe('Emoji or icon for the Dashboard card'),
  color: z.string().optional().default('#2563eb').describe('Hex accent color for the card'),
};

export const daggerBuildSchema = {
  appDir: z
    .string()
    .describe('Path to the artifact app directory (e.g., agent-app, chi-dao-app)'),
  publish: z
    .boolean()
    .optional()
    .default(true)
    .describe('Automatically publish the built bundle to Dashboard after building'),
};
