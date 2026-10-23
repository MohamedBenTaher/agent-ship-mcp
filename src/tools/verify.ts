import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Store } from '../domain.js';
import { runVerify } from '../verify/verify.js';
import { toolFailure, toolResult } from './result.js';
import { storeSchema } from './schemas.js';

export function registerVerify(server: McpServer): void {
  server.registerTool(
    'verify',
    {
      description:
        'Compare a sealed packet against read-only store state and the current snapshot, and return one acceptance-readiness report: findings by source (packet, snapshot, live), version and identity drift, click-paths for steps no API performs, payload hashes, and reader provenance. This is read-only: it never writes to a store and never changes the packet.',
      inputSchema: z.object({
        packetId: z.string(),
        stores: z.array(storeSchema).optional(),
      }),
    },
    async (input) => {
      try {
        return toolResult(
          await runVerify({
            packetId: input.packetId,
            stores: input.stores as Store[] | undefined,
          }),
        );
      } catch (error) {
        return toolFailure(error);
      }
    },
  );
}
