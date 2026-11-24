import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runRenderFeature } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { CAPTION_GUIDANCE, TASTE_GUIDANCE } from '../render/guidance.js';
import { toolResult } from './result.js';

export function registerRenderFeatureGraphic(server: McpServer): void {
  server.registerTool(
    'render_feature_graphic',
    {
      description: `Render the Google Play feature graphic at the snapshot size. Locale, headline, and subhead default to the project identity and first locale. This does not render screenshots. ${TASTE_GUIDANCE} ${CAPTION_GUIDANCE}`,
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        locale: z.string().optional(),
        headline: z.string().optional(),
        subhead: z.string().optional(),
      }),
    },
    async (input) =>
      toolResult(
        await runRenderFeature({ ...input, projectRoot: resolveProjectRoot(input.projectRoot) }),
      ),
  );
}
