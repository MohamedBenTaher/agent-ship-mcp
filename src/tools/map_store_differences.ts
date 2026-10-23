import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { DataPractice } from '../domain.js';
import { runMapDifferences } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';
import { practiceSchema } from './schemas.js';

export function registerMapStoreDifferences(server: McpServer): void {
  server.registerTool(
    'map_store_differences',
    {
      description:
        'Project neutral privacy practices onto Apple and Google using the snapshot data-type map. Verified rows project both ways. Unverified rows warn and do not block. A data type with no row blocks, and the message names it.',
      inputSchema: z.object({
        practices: z.array(practiceSchema),
        encryptionInTransit: z.boolean().optional(),
        deletionMechanism: z.boolean().optional(),
        projectRoot: z.string().optional(),
      }),
    },
    async (input) =>
      toolResult(
        runMapDifferences({
          practices: input.practices as DataPractice[],
          encryptionInTransit: input.encryptionInTransit,
          deletionMechanism: input.deletionMechanism,
          projectRoot: resolveProjectRoot(input.projectRoot),
        }),
      ),
  );
}
