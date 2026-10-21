import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runOpenReview } from '../pipeline.js';
import { toolResult } from './result.js';

export function registerOpenReview(server: McpServer): void {
  server.registerTool(
    'open_review',
    {
      description:
        'Write a self-contained review.html for a packet in its directory and return the local path and file:// URL. Drafts are rendered and marked NOT SUBMITTABLE. This does not start a server, open a browser, or contact a store. The page cannot record approval.',
      inputSchema: z.object({ packetId: z.string() }),
    },
    async ({ packetId }) => toolResult(runOpenReview(packetId)),
  );
}
