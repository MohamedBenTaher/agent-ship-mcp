import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runExportVariantBoard } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';

export function registerExportVariantBoard(server: McpServer): void {
  server.registerTool(
    'export_variant_board',
    {
      description:
        'Export a variant board package for design editors (Doop, Figma, Penpot): copies every Apple creative variant image and writes board.json with frame specs, labels, current picks and copyable record_creative_pick calls. Create one frame per entry in your design editor, let a human pick, then record_creative_pick and re-seal. With packetId it exports from that sealed packet; otherwise from the latest render.',
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        packetId: z.string().optional(),
      }),
    },
    async (input) =>
      toolResult(
        await runExportVariantBoard({
          ...input,
          projectRoot: resolveProjectRoot(input.projectRoot),
        }),
      ),
  );
}
