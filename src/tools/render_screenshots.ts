import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Store } from '../domain.js';
import { runRenderScreenshots } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';
import { storeSchema } from './schemas.js';

export function registerRenderScreenshots(server: McpServer): void {
  server.registerTool(
    'render_screenshots',
    {
      description:
        'Render store screenshots at the snapshot pixel sizes from captures and design tokens. Captures and captions default to the last capture_screenshots run and the project identity.',
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        stores: z.array(storeSchema),
        captures: z
          .array(
            z.object({
              id: z.string(),
              path: z.string(),
              locale: z.string(),
              captionSharedFrom: z.string().optional(),
            }),
          )
          .optional(),
        captions: z
          .array(
            z.object({
              locale: z.string(),
              captureId: z.string(),
              headline: z.string(),
              subhead: z.string(),
            }),
          )
          .optional(),
      }),
    },
    async (input) =>
      toolResult(
        await runRenderScreenshots({
          projectRoot: resolveProjectRoot(input.projectRoot),
          stores: input.stores as Store[],
          captures: input.captures,
          captions: input.captions,
        }),
      ),
  );
}
