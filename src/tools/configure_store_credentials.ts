import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import {
  configureCredentials,
  credentialGuides,
  credentialStatus,
  credentialsFile,
  removeCredentials,
} from '../stores/credentials.js';
import { toolResult } from './result.js';

export function registerConfigureStoreCredentials(server: McpServer): void {
  server.registerTool(
    'configure_store_credentials',
    {
      description:
        "Optional store API access that lets submit automate App Store Connect and Google Play. Call with no arguments to get each store's status and the step-by-step guide for generating its key; show those steps to the user and ask whether they want to provide the keys. Call with apple and/or google to validate the values offline and save them. Only key file paths and public ids are stored (in the AgentShip home, mode 0600), never key contents, and nothing is written into a packet. Environment variables still take precedence. Invalid values are reported and not saved.",
      inputSchema: z.object({
        apple: z
          .object({
            keyId: z.string().describe('10-character Key ID from App Store Connect'),
            issuerId: z.string().describe('Issuer ID (UUID) shown above the keys table'),
            keyPath: z.string().describe('Path to the downloaded AuthKey_XXXXXXXXXX.p8 file'),
          })
          .optional(),
        google: z
          .object({
            serviceAccountPath: z
              .string()
              .describe('Path to the Google Cloud service account JSON key'),
          })
          .optional(),
        remove: z.array(z.enum(['apple', 'google'])).optional(),
      }),
    },
    async ({ apple, google, remove }) => {
      if (remove?.length) {
        removeCredentials(remove);
      }
      const configured = apple || google ? configureCredentials({ apple, google }) : undefined;
      const statuses = (['apple', 'google'] as const).map((store) => credentialStatus(store));
      const missing = statuses.filter((status) => status.state !== 'configured');
      return toolResult({
        file: credentialsFile(),
        ...(configured ? { saved: configured.saved, results: configured.statuses } : {}),
        statuses,
        guides: credentialGuides().filter((guide) =>
          missing.some((status) => status.store === guide.store),
        ),
        optional: true,
      });
    },
  );
}
