import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runExportDesignTokens } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';

export function registerExportDesignTokens(server: McpServer): void {
  server.registerTool(
    'export_design_tokens',
    {
      description:
        'Export the extracted design tokens for design editors. format=dtcg writes W3C Design Tokens to agentship/design-tokens.json (consumed by Figma variables/plugins, Penpot and other DTCG tools); format=figma writes Figma Tokens JSON; format=agentship writes the canonical agentship.tokens.json. Fonts are referenced by relative file paths, never embedded.',
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        format: z.enum(['dtcg', 'figma', 'agentship']).optional(),
        outputPath: z.string().optional(),
      }),
    },
    async (input) =>
      toolResult(
        await runExportDesignTokens({
          ...input,
          projectRoot: resolveProjectRoot(input.projectRoot),
        }),
      ),
  );
}
