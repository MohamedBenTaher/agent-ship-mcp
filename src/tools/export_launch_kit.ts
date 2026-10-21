import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { LaunchKitRefusal } from '../launch/kit.js';
import { runExportLaunchKit } from '../pipeline.js';
import { toolResult } from './result.js';

export function registerExportLaunchKit(server: McpServer): void {
  server.registerTool(
    'export_launch_kit',
    {
      description:
        'Export a local Launch Kit only when every targeted store is approved or released. in_review, submitted, unknown, and a sealed packet with no status return launch_kit.not_approved and write nothing. This does not contact a store, does not post, and does not mark the packet approved.',
      inputSchema: z.object({ packetId: z.string() }),
    },
    async ({ packetId }) => {
      try {
        return toolResult(await runExportLaunchKit(packetId));
      } catch (error) {
        if (error instanceof LaunchKitRefusal) {
          return toolResult({ error: error.code, message: error.message }, true);
        }
        throw error;
      }
    },
  );
}
