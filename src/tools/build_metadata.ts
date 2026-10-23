import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Store } from '../domain.js';
import { runBuildMetadata } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';
import { storeSchema } from './schemas.js';

export function registerBuildMetadata(server: McpServer): void {
  server.registerTool(
    'build_metadata',
    {
      description:
        "Draft listing copy from the project description or sourceText. Empty grounding is a blocker. Apple what's new is omitted unless changelog is set.",
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        locales: z.array(z.string()),
        stores: z.array(storeSchema),
        sourceText: z.string().optional(),
        changelog: z.string().optional(),
      }),
    },
    async (input) =>
      toolResult(
        await runBuildMetadata({
          projectRoot: resolveProjectRoot(input.projectRoot),
          locales: input.locales,
          stores: input.stores as Store[],
          sourceText: input.sourceText,
          changelog: input.changelog,
        }),
      ),
  );
}
