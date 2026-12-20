import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runRenderFeature } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { CAPTION_GUIDANCE, PANEL_HTML_GUIDANCE, TASTE_GUIDANCE } from '../render/guidance.js';
import { toolResult } from './result.js';

export function registerRenderFeatureGraphic(server: McpServer): void {
  server.registerTool(
    'render_feature_graphic',
    {
      description: `Render the Google Play feature graphic at the snapshot size. Locale, headline, and subhead default to the project identity and first locale. Pass locales plus translated captions to render one feature graphic per covered language. Pass panelHtmlPath to render the feature graphic from an agent-authored .panel with data-slot="play.feature_graphic" (1024×500 ratio) instead. This does not render screenshots. ${PANEL_HTML_GUIDANCE} ${TASTE_GUIDANCE} ${CAPTION_GUIDANCE}`,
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
        panelHtmlPath: z
          .string()
          .optional()
          .describe(
            'Path (relative to project root) to an agent-authored HTML file with a .panel[data-slot="play.feature_graphic"] at 1024×500 ratio. Rendered via Chromium; needs Chrome/Chromium.',
          ),
      }),
    },
    async (input) =>
      toolResult(
        await runRenderFeature({ ...input, projectRoot: resolveProjectRoot(input.projectRoot) }),
      ),
  );
}
