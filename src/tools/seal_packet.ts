import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Store } from '../domain.js';
import { runSeal } from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { actionPlan } from '../review/actions.js';
import { storeAccessRequest } from '../stores/credentials.js';
import { toolFailure, toolResult } from './result.js';
import { storeSchema } from './schemas.js';

export function registerSealPacket(server: McpServer): void {
  server.registerTool(
    'seal_packet',
    {
      description:
        'Write a versioned submission packet and copy sheet. Set confirmCopy and confirmPrivacy only after the user has agreed to the exact draft. A packet with blockers is saved as a draft and is not submittable. Set privacyAnswersEntered only after the human has entered the Apple nutrition label. That records an attestation and does not write the label. policyAnswers for age rating, Play content rating, agreements, export compliance, and category are stored on the packet and are not posted. Category stays unsent until confirmed. The result carries actionPlan (each item owned by fixed, agent or you: tell the user what was fixed, run the agent tool calls, and walk the user through their steps) and storeAccess (when storeAccess.ask is set, ask the user whether they want to provide the optional store API keys and show the steps in storeAccess.guides).',
      inputSchema: z.object({
        projectRoot: z.string().optional(),
        stores: z.array(storeSchema),
        locales: z.array(z.string()),
        confirmCopy: z.boolean(),
        confirmPrivacy: z.boolean(),
        requiresLogin: z.boolean(),
        reviewContact: z
          .object({
            name: z.string(),
            email: z.string(),
            phone: z.string(),
            notes: z.string().optional(),
          })
          .optional(),
        demoAccount: z.object({ username: z.string(), password: z.string() }).optional(),
        acknowledgeWarningIds: z.array(z.string()).optional(),
        confirmedLocales: z.array(z.string()).optional(),
        privacyAnswersEntered: z.boolean().optional(),
        policyAnswers: z
          .object({
            ageRating: z.record(z.string(), z.string()).optional(),
            contentRating: z.record(z.string(), z.string()).optional(),
            agreements: z.record(z.string(), z.string()).optional(),
            exportCompliance: z.record(z.string(), z.string()).optional(),
            category: z
              .object({
                apple: z.string().optional(),
                google: z.string().optional(),
                confirmed: z.boolean().optional(),
              })
              .optional(),
          })
          .optional(),
        parentPacketId: z.string().optional(),
      }),
    },
    async (input) => {
      try {
        const sealed = await runSeal({
          ...input,
          projectRoot: resolveProjectRoot(input.projectRoot),
          stores: input.stores as Store[],
        });
        return toolResult({
          ...sealed,
          ...(sealed.manifest
            ? {
                actionPlan: actionPlan(sealed.manifest),
                storeAccess: storeAccessRequest(sealed.manifest.stores),
              }
            : {}),
        });
      } catch (error) {
        return toolFailure(error);
      }
    },
  );
}
