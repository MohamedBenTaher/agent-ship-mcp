import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runRecordCreativePick } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';

export function registerRecordCreativePick(server: McpServer): void {
  server.registerTool(
    'record_creative_pick',
    {
      description:
        'Record which creative variant (a = category preset layout, b = alternate layout) to use for an Apple product page header or Search results image in each locale. Call after the user picks a variant in the review page, then re-seal so the new packet records the pick in creativePicks and the Launch Kit exports only the picked images. Variants are rendered by render_screenshots.',
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        slot: z.enum(['apple.product_page_header', 'apple.search_results']),
        locale: z.string(),
        variant: z.enum(['a', 'b']),
      }),
    },
    async (input) =>
      toolResult(
        await runRecordCreativePick({
          ...input,
          projectRoot: resolveProjectRoot(input.projectRoot),
        }),
      ),
  );
}
