import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runCaptureScreenshots } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { CAPTURE_STATE_GUIDANCE, TASTE_GUIDANCE } from '../render/guidance.js';
import { toolResult } from './result.js';

export function registerCaptureScreenshots(server: McpServer): void {
  server.registerTool(
    'capture_screenshots',
    {
      description: `Collect screenshots for the store renderer from a configured capture provider. A directory provider scans images; a command provider runs the configured shell command in the app root and reads the images it writes into $AGENTSHIP_CAPTURE_OUT (for example Maestro takeScreenshot, a Flutter integration test, or a Detox test). The command comes only from agentship.project.json. This never launches the app by itself. ${TASTE_GUIDANCE} ${CAPTURE_STATE_GUIDANCE}`,
      inputSchema: z.object({ projectRoot: z.string().optional() }),
    },
    async ({ projectRoot }) => {
      try {
        return toolResult(
          await runCaptureScreenshots({ projectRoot: resolveProjectRoot(projectRoot) }),
        );
      } catch (error) {
        if (error instanceof Error) {
          return toolResult({ error: 'capture.failed', message: error.message }, true);
        }
        throw error;
      }
    },
  );
}
