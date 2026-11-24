import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { getPacket, runOpenReview } from '../pipeline.js';
import { actionPlan } from '../review/actions.js';
import { storeAccessRequest } from '../stores/credentials.js';
import { toolResult } from './result.js';

export function registerOpenReview(server: McpServer): void {
  server.registerTool(
    'open_review',
    {
      description:
        'Write a self-contained review.html for a packet in its directory, plus one ZIP of images per store, and return the local path and file:// URL. The page has an action plan, copy buttons on every generated field, zoomable and downloadable images, and the optional store API key steps. Drafts are rendered and marked NOT SUBMITTABLE. This does not start a server, open a browser, or contact a store. The page cannot record approval. When storeAccess.ask is set, ask the user whether they want to provide the optional store API keys.',
      inputSchema: z.object({ packetId: z.string() }),
    },
    async ({ packetId }) => {
      const review = runOpenReview(packetId);
      const { manifest } = getPacket(packetId);
      return toolResult({
        ...review,
        actionPlan: actionPlan(manifest),
        storeAccess: storeAccessRequest(manifest.stores),
      });
    },
  );
}
