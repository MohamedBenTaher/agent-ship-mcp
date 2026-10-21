import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runRecordReviewDecision } from '../pipeline.js';
import { toolResult } from './result.js';

export function registerRecordReviewDecision(server: McpServer): void {
  server.registerTool(
    'record_review_decision',
    {
      description:
        'Record a human approved or rejected decision for one packet content hash. The decision is stored with a timestamp and counts only for that exact hash. A later change to the packet voids it. The file:// review page cannot call this tool.',
      inputSchema: z.object({
        packetId: z.string(),
        decision: z.enum(['approved', 'rejected']),
        packetHash: z.string().min(1),
      }),
    },
    async (input) =>
      toolResult(
        runRecordReviewDecision({
          packetId: input.packetId,
          decision: input.decision,
          packetHash: input.packetHash,
        }),
      ),
  );
}
