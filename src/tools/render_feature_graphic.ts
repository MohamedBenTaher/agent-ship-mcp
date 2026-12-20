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
      description: `Render the Google Play feature graphic at the snapshot size. Locale, headline, and subhead default to the project identity and first locale. Pass locales plus translated captions to render one feature graphic per covered language. This does not render screenshots. ${TASTE_GUIDANCE} ${CAPTION_GUIDANCE}`,
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        locale: z.string().optional(),
        headline: z.string().optional(),
        subhead: z.string().optional(),
        locales: z.array(z.string()).optional(),
        captions: z
          .array(
            z.object({
              locale: z.string(),
              headline: z.string(),
              subhead: z.string().optional(),
            }),
          )
          .optional(),
        backend: z
          .enum(['vector', 'html'])
          .optional()
          .describe(
            'vector (default, Takumi, deterministic) or html (Chromium/Playwright, richer CSS; needs Chrome/Chromium)',
          ),
      }),
    },
    async (input) =>
      toolResult(
        await runRenderFeature({ ...input, projectRoot: resolveProjectRoot(input.projectRoot) }),
      ),
  );
}
