import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runPushDesignTokensToFigma } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';

export function registerPushDesignTokens(server: McpServer): void {
  server.registerTool(
    'push_design_tokens',
    {
      description:
        'Push the extracted design tokens into a Figma file as variables in the "AgentShip" collection (created when missing, existing variables updated by name). Requires FIGMA_ACCESS_TOKEN with file-variables write access; the Figma REST variables-write API may require an Enterprise plan — failures report the API status. File-based alternative: export_design_tokens {format:"figma"}.',
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        figmaFileKey: z.string(),
      }),
    },
    async (input) =>
      toolResult(
        await runPushDesignTokensToFigma({
          ...input,
          projectRoot: resolveProjectRoot(input.projectRoot),
        }),
      ),
  );
}
