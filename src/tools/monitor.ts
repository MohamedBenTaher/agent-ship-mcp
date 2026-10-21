import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runMonitor } from '../pipeline.js';
import { toolResult } from './result.js';

export function registerMonitor(server: McpServer): void {
  server.registerTool(
    'monitor',
    {
      description:
        'Read store status for a packet. waitMs 0 (the default) is one poll. A positive waitMs sleeps between polls with ±10% jitter, 60s while a build is processing and 15min while submitted or in_review, honors Retry-After on 429, and stops at 30 minutes. A packet already released, rejected, or metadata_rejected gets one confirming read. Without credentials this does not invent a remote status and does not spin. AGENTSHIP_MOCK_STATES skips the network.',
      inputSchema: z.object({
        packetId: z.string(),
        waitMs: z.number().int().nonnegative().optional(),
      }),
    },
    async ({ packetId, waitMs }) => toolResult(await runMonitor(packetId, { waitMs })),
  );
}
