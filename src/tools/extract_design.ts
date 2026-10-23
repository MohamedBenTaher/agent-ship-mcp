import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { extractProjectDesign } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';

export function registerExtractDesign(server: McpServer): void {
  server.registerTool(
    'extract_design',
    {
      description:
        'Extract design tokens from static project files. An optional background replaces the generated background only.',
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        backgroundPath: z.string().optional(),
      }),
    },
    async ({ projectRoot, backgroundPath }) =>
      toolResult(await extractProjectDesign(resolveProjectRoot(projectRoot), backgroundPath)),
  );
}
