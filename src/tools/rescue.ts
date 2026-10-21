import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runRescue } from '../pipeline.js';
import { toolResult } from './result.js';
import { storeSchema } from './schemas.js';

export function registerRescue(server: McpServer): void {
  server.registerTool(
    'rescue',
    {
      description:
        'Apply a metadata, asset, or privacy rejection to a new child packet. A build or human action creates no child. The fourth attempt for the same store version returns rescue.limit. Rescue never submits. The child needs a fresh review approval of its own packet hash. Set confirmCopy and confirmPrivacy only after the user agrees.',
      inputSchema: z.object({
        packetId: z.string(),
        store: storeSchema,
        rawText: z.string(),
        confirmCopy: z.boolean(),
        confirmPrivacy: z.boolean(),
      }),
    },
    async (input) => toolResult(await runRescue(input)),
  );
}
