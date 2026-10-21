import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Store } from '../domain.js';
import { runSubmit } from '../pipeline.js';
import { toolResult } from './result.js';
import { storeSchema } from './schemas.js';

export function registerSubmit(server: McpServer): void {
  server.registerTool(
    'submit',
    {
      description:
        'Dry-run a sealed packet by default. A store write happens only when dryRun is false, confirmSubmit is true, record_review_decision approved the current packet hash, and store credentials are in the environment. Otherwise the result is needs_human or sealed and executed is empty.',
      inputSchema: z.object({
        packetId: z.string(),
        stores: z.array(storeSchema),
        dryRun: z.boolean().default(true),
        confirmSubmit: z.boolean().default(false),
        buildId: z.string().optional(),
        playVersionCode: z.number().int().positive().optional(),
        playTrack: z.string().optional(),
        playBundlePath: z.string().optional(),
        playDataSafetyFiled: z.boolean().optional(),
        release: z.enum(['manual', 'automatic']).default('manual'),
      }),
    },
    async (input) =>
      toolResult(
        await runSubmit({
          packetId: input.packetId,
          stores: input.stores as Store[],
          dryRun: input.dryRun,
          confirmSubmit: input.confirmSubmit,
          release: input.release,
          buildId: input.buildId,
          playVersionCode: input.playVersionCode,
          playTrack: input.playTrack,
          playBundlePath: input.playBundlePath,
          playDataSafetyFiled: input.playDataSafetyFiled,
        }),
      ),
  );
}
