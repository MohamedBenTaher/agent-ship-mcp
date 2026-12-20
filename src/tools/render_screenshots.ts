import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Store } from '../domain.js';
import { runRenderScreenshots } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { CAPTION_GUIDANCE, PANEL_HTML_GUIDANCE, TASTE_GUIDANCE } from '../render/guidance.js';
import { toolResult } from './result.js';
import { storeSchema } from './schemas.js';

export function registerRenderScreenshots(server: McpServer): void {
  server.registerTool(
    'render_screenshots',
    {
      description: `Render store screenshots at the snapshot pixel sizes from captures and design tokens. Captures and captions default to the last capture_screenshots run and the screen map. Pass captions explicitly: defaults are placeholders. Capture order is slide order. Pass locales to render every covered language: each locale uses its own captures when present (name files with the locale, e.g. fr-FR/home.png), otherwise the primary capture with your translated caption for that locale; locales with neither are skipped with a finding. Pass backend: "html" for the optional Chromium CSS renderer (richer shadows, bezels and callout chips; needs Chrome/Chromium), or keep the default vector backend for byte-reproducible output. ${PANEL_HTML_GUIDANCE} ${TASTE_GUIDANCE} ${CAPTION_GUIDANCE}`,
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        stores: z.array(storeSchema),
        locales: z
          .array(z.string())
          .optional()
          .describe('Target locales to expand captures/captions across (e.g. ["en-US","fr-FR"])'),
        backend: z
          .enum(['vector', 'html'])
          .optional()
          .describe(
            'vector (default, Takumi, deterministic) or html (Chromium/Playwright, richer CSS; needs playwright-core + Chrome/Chromium)',
          ),
        panelHtmlPath: z
          .string()
          .optional()
          .describe(
            'Path to an agent-authored HTML file (relative to project root) with .panel elements. Each .panel has data-slot: screenshots (apple.iphone, apple.ipad, play.phone, play.tablet7, play.tablet10) plus optional overrides for apple.product_page_header, apple.search_results (data-variant a/b optional) and play.feature_graphic; optional data-locale, data-capture. Rendered at store pixel size via Chromium; needs Chrome/Chromium.',
          ),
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
              headline: z
                .string()
                .describe('2-5 words. Wrap one key word in *asterisks* to highlight it.'),
              subhead: z.string().describe('One concrete line, at most 7 words.'),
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
          locales: input.locales,
          backend: input.backend,
          panelHtmlPath: input.panelHtmlPath,
        }),
      ),
  );
}
