import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runGenerateReport } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';

export function registerGenerateReport(server: McpServer): void {
  server.registerTool(
    'generate_report',
    {
      description:
        'Render an HTML dashboard of everything done so far for the app: project, pipeline step status, findings grouped, rendered assets, metadata drafts, privacy practices, and the sealed packet status. Writes agentship-report.html into the app repo and returns the path and a summary.',
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        packetId: z.string().optional(),
        outputPath: z.string().optional(),
      }),
    },
    async (input) => {
      try {
        return toolResult(
          await runGenerateReport({
            projectRoot: resolveProjectRoot(input.projectRoot),
            packetId: input.packetId,
            outputPath: input.outputPath,
          }),
        );
      } catch (error) {
        if (error instanceof Error) {
          return toolResult({ error: 'report.failed', message: error.message }, true);
        }
        throw error;
      }
    },
  );
}
