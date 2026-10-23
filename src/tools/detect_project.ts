import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { detectProject } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';

export function registerDetectProject(server: McpServer): void {
  server.registerTool(
    'detect_project',
    {
      description:
        'Detect a React Native or Flutter app and normalize it to the internal project model.',
      inputSchema: z.object({ projectRoot: z.string().optional() }),
    },
    async ({ projectRoot }) => toolResult(await detectProject(resolveProjectRoot(projectRoot))),
  );
}
