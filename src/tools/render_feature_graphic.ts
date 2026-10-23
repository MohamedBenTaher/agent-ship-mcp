import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runRenderFeature } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';

export function registerRenderFeatureGraphic(server: McpServer): void {
  server.registerTool(
    'render_feature_graphic',
    {
      description:
        'Render the Google Play feature graphic at the snapshot size. This does not render screenshots.',
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        locale: z.string(),
        headline: z.string(),
        subhead: z.string().optional(),
      }),
    },
    async (input) =>
      toolResult(
        await runRenderFeature({ ...input, projectRoot: resolveProjectRoot(input.projectRoot) }),
      ),
  );
}
