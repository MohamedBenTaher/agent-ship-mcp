import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runImportDesignTokens } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';

export function registerImportDesignTokens(server: McpServer): void {
  server.registerTool(
    'import_design_tokens',
    {
      description:
        'Import design tokens from a design editor and write them to agentship.tokens.json, then re-extract. sourcePath accepts W3C DTCG JSON or Figma Tokens JSON exported from Figma/Penpot/other editors. figmaFileKey imports live Figma variables via the Figma REST API (requires FIGMA_ACCESS_TOKEN, file_content:read scope). Unmapped tokens are reported as warnings, never guessed.',
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        sourcePath: z.string().optional(),
        figmaFileKey: z.string().optional(),
      }),
    },
    async (input) =>
      toolResult(
        await runImportDesignTokens({
          ...input,
          projectRoot: resolveProjectRoot(input.projectRoot),
        }),
      ),
  );
}
