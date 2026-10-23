import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Store } from '../domain.js';
import { runPreflight } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';
import { storeSchema } from './schemas.js';

export function registerPreflight(server: McpServer): void {
  server.registerTool(
    'preflight',
    {
      description: 'Run the rejection-risk linter. Blockers cannot be acknowledged. Warnings can.',
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        stores: z.array(storeSchema),
        locales: z.array(z.string()),
      }),
    },
    async ({ projectRoot, stores, locales }) =>
      toolResult(
        await runPreflight({
          projectRoot: resolveProjectRoot(projectRoot),
          stores: stores as Store[],
          locales,
        }),
      ),
  );
}
