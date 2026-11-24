import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { type FlowProvider, generateCaptureFlow } from '../captures/flow.js';
import { detectProject } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { CAPTURE_STATE_GUIDANCE, TASTE_GUIDANCE } from '../render/guidance.js';
import { toolResult } from './result.js';

export function registerGenerateCaptureFlow(server: McpServer): void {
  server.registerTool(
    'generate_capture_flow',
    {
      description: `Write a capture flow (Maestro YAML, Flutter integration_test + driver, or Detox test) from a natural-language prompt describing the screens to capture. The generated file wires screenshots into the capture provider output directory and returns the exact command and the captures config to add to agentship.project.json. The client agent is expected to expand the prompt into concrete taps and keep one screenshot per screen. ${TASTE_GUIDANCE} ${CAPTURE_STATE_GUIDANCE}`,
      inputSchema: z.object({
        prompt: z.string().optional(),
        provider: z.enum(['maestro', 'flutter', 'detox']),
        projectRoot: z.string().optional(),
        appId: z.string().optional(),
        applicationId: z.string().optional(),
        outputDir: z.string().optional(),
        screens: z
          .array(
            z.object({
              id: z.string(),
              name: z.string(),
              features: z.array(z.string()),
              route: z.string().optional(),
            }),
          )
          .optional(),
      }),
    },
    async (input) => {
      try {
        const root = resolveProjectRoot(input.projectRoot);
        const detected = await detectProject(root);
        const appId =
          input.appId ??
          detected.chosen?.identity.ios?.bundleId ??
          detected.chosen?.identity.android?.applicationId;
        return toolResult(
          generateCaptureFlow(root, {
            prompt: input.prompt,
            provider: input.provider as FlowProvider,
            appId,
            applicationId: input.applicationId,
            outputDir: input.outputDir,
            screens: input.screens,
          }),
        );
      } catch (error) {
        if (error instanceof Error) {
          return toolResult({ error: 'capture_flow.failed', message: error.message }, true);
        }
        throw error;
      }
    },
  );
}
