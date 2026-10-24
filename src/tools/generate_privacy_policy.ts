import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { DataPractice } from '../domain.js';
import { runGeneratePrivacyPolicy } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { toolResult } from './result.js';
import { practiceSchema } from './schemas.js';

export function registerGeneratePrivacyPolicy(server: McpServer): void {
  server.registerTool(
    'generate_privacy_policy',
    {
      description:
        'Draft a privacy policy from the stored data practices and security answers and write it into the app repo. The draft is not legal advice and is not filed anywhere. It uses the practices from a sealed packet, the provided practices, or the last map_store_differences call, and marks missing retention/third-party/security facts as TODO.',
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        packetId: z.string().optional(),
        practices: z.array(practiceSchema).optional(),
        companyName: z.string(),
        contactEmail: z.string(),
        effectiveDate: z.string(),
        websiteUrl: z.string().optional(),
        address: z.string().optional(),
        retention: z.string().optional(),
        thirdParties: z.array(z.string()).optional(),
        childrenDirected: z.boolean().optional(),
        jurisdiction: z.string().optional(),
        outputPath: z.string().optional(),
      }),
    },
    async (input) => {
      try {
        return toolResult(
          await runGeneratePrivacyPolicy({
            projectRoot: resolveProjectRoot(input.projectRoot),
            packetId: input.packetId,
            practices: input.practices as DataPractice[] | undefined,
            companyName: input.companyName,
            contactEmail: input.contactEmail,
            effectiveDate: input.effectiveDate,
            websiteUrl: input.websiteUrl,
            address: input.address,
            retention: input.retention,
            thirdParties: input.thirdParties,
            childrenDirected: input.childrenDirected,
            jurisdiction: input.jurisdiction,
            outputPath: input.outputPath,
          }),
        );
      } catch (error) {
        if (error instanceof Error) {
          return toolResult({ error: 'privacy_policy.failed', message: error.message }, true);
        }
        throw error;
      }
    },
  );
}
