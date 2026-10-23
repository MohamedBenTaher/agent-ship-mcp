import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { getPacket } from '../pipeline.js';
import { toolFailure, toolResult } from './result.js';

export function registerGetPacket(server: McpServer): void {
  server.registerTool(
    'get_packet',
    {
      description: 'Read a saved packet and the latest status events without polling the store.',
      inputSchema: z.object({ packetId: z.string() }),
    },
    async ({ packetId }) => {
      try {
        return toolResult(getPacket(packetId));
      } catch (error) {
        return toolFailure(error);
      }
    },
  );
}
