import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runExplain } from '../pipeline.js';
import { toolResult } from './result.js';
import { storeSchema } from './schemas.js';

export function registerExplainStoreError(server: McpServer): void {
  server.registerTool(
    'explain_store_error',
    {
      description:
        'Translate a store error or rejection into a change list. Unknown messages stay unknown.',
      inputSchema: z.object({
        store: storeSchema,
        rawText: z.string(),
        code: z.string().optional(),
        packetId: z.string().optional(),
      }),
    },
    async (input) => toolResult(runExplain(input)),
  );
}
