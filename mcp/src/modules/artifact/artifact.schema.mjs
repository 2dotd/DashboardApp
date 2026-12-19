import { z } from 'zod';

export const ARTIFACT_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const dashboardStatusSchema = {};

export const listArtifactsSchema = {};

export const registerArtifactSchema = {
  name: z
    .string()
    .regex(ARTIFACT_NAME_REGEX)
    .describe('Module Federation artifact name (e.g., remote_orders)'),
  entry: z
    .string()
    .url()
    .describe('URL to mf-manifest.json (e.g., http://localhost:3004/mf-manifest.json)'),
  label: z.string().optional().describe('Display name shown on the Dashboard card'),
  exposedModule: z
    .string()
    .optional()
    .default('./App')
    .describe('Exposed module path (default: ./App)'),
  description: z.string().optional().describe('Short description of the artifact'),
  version: z.string().optional().default('1.0.0').describe('Artifact semantic version'),
  owner: z.string().optional().default('').describe('Owning team or author'),
  icon: z.string().optional().default('🧩').describe('Emoji or icon for the Dashboard card'),
  color: z.string().optional().default('#2563eb').describe('Hex accent color for the card'),
  tags: z.array(z.string()).optional().default([]).describe('List of tags for categorization'),
};

export const unregisterArtifactSchema = {
  name: z
    .string()
    .regex(ARTIFACT_NAME_REGEX)
    .describe('Name of the artifact to unregister (e.g., remote_agent)'),
};

export const publishArtifactSchema = {
  appDir: z
    .string()
    .describe('Path to the artifact app directory (e.g., agent-app or an absolute path)'),
};

export const cleanArtifactsSchema = {
  names: z
    .array(z.string().regex(ARTIFACT_NAME_REGEX))
    .optional()
    .describe('List of artifact names to delete (leave empty to delete all except `keep`)'),
  keep: z
    .array(z.string().regex(ARTIFACT_NAME_REGEX))
    .optional()
    .default([])
    .describe('List of artifact names to keep'),
};
