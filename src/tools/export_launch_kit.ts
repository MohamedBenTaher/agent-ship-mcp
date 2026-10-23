import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runExportLaunchKit } from '../pipeline.js';
import { toolFailure, toolResult } from './result.js';

export function registerExportLaunchKit(server: McpServer): void {
  server.registerTool(
    'export_launch_kit',
    {
      description:
        'Export a local Launch Kit only when every targeted store has a store-confirmed approved or released status. in_review, submitted, unknown, rehearsal, local, and a sealed packet with no status return launch_kit.not_approved and write nothing. This does not contact a store, does not post, and does not mark the packet approved.',
      inputSchema: z.object({ packetId: z.string() }),
    },
    async ({ packetId }) => {
      try {
        return toolResult(await runExportLaunchKit(packetId));
      } catch (error) {
        return toolFailure(error);
      }
    },
  );
}
