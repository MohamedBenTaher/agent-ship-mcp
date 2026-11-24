import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { detectProject } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { SCREEN_STORY_GUIDANCE, TASTE_GUIDANCE } from '../render/guidance.js';
import { type AppScreen, buildScreenMap, writeScreenMap } from '../screens/map.js';
import { toolResult } from './result.js';

export function registerMapAppScreens(server: McpServer): void {
  server.registerTool(
    'map_app_screens',
    {
      description: `Create the app screen map before capturing screenshots. Writes agentship/app-screen-map.json and .md in the app repo: one row per screen with its features, route, and screenshot file. Provide structured screens, or a prompt describing the main screens and the tool drafts the map. generate_capture_flow reads this map automatically and takes one screenshot per screen. ${TASTE_GUIDANCE} ${SCREEN_STORY_GUIDANCE}`,
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        prompt: z
          .string()
          .optional()
          .describe(
            'Natural-language description of the main screens, e.g. "home, saved tab, settings".',
          ),
        screens: z
          .array(
            z.object({
              id: z.string().optional(),
              name: z.string(),
              features: z.array(z.string()).optional(),
              route: z.string().optional(),
              steps: z
                .array(
                  z.object({
                    action: z.enum(['tap', 'input', 'wait', 'back', 'scroll', 'screenshot']),
                    value: z.string().optional(),
                  }),
                )
                .optional(),
            }),
          )
          .optional(),
      }),
    },
    async (input) => {
      try {
        const root = resolveProjectRoot(input.projectRoot);
        const detected = await detectProject(root);
        const project = detected.chosen;
        if (!project) {
          return toolResult(
            {
              error: 'screen_map.no_project',
              message: 'Could not detect one React Native or Flutter app at the project root.',
            },
            true,
          );
        }
        const map = buildScreenMap({
          app: project.identity.displayName,
          framework: project.framework,
          prompt: input.prompt,
          screens: input.screens as AppScreen[] | undefined,
        });
        const paths = writeScreenMap(root, map);
        return toolResult({
          map,
          jsonPath: paths.jsonPath,
          markdownPath: paths.markdownPath,
          next: [
            'Review and edit agentship/app-screen-map.json: add features, routes, and capture steps per screen.',
            'Run generate_capture_flow (provider maestro, flutter, or detox); it reads the map and emits one takeScreenshot per screen.',
            'Run capture_screenshots, then render_screenshots.',
          ],
        });
      } catch (error) {
        if (error instanceof Error) {
          return toolResult({ error: 'screen_map.failed', message: error.message }, true);
        }
        throw error;
      }
    },
  );
}
