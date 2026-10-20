import { createRequire } from 'node:module';
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { DataPractice, Store } from './domain.js';
import { LaunchKitRefusal } from './launch/kit.js';
import {
  detectProject,
  extractProjectDesign,
  getPacket,
  runBuildMetadata,
  runExplain,
  runExportLaunchKit,
  runMapDifferences,
  runMonitor,
  runOpenReview,
  runPreflight,
  runRecordReviewDecision,
  runRenderFeature,
  runRenderScreenshots,
  runRescue,
  runSeal,
  runSubmit,
} from './pipeline.js';

const require = createRequire(import.meta.url);
const VERSION = (require('../package.json') as { version: string }).version;

const store = z.enum(['apple', 'google']);
const practice = z.object({
  dataTypeId: z.string(),
  collected: z.boolean(),
  shared: z.boolean(),
  linkedToUser: z.boolean(),
  usedForTracking: z.boolean(),
  optional: z.boolean(),
  ephemeral: z.boolean(),
  purposes: z.array(
    z.enum([
      'app_functionality',
      'analytics',
      'personalization',
      'third_party_advertising',
      'developer_advertising',
      'developer_communications',
      'fraud_security_compliance',
      'account_management',
      'other',
    ]),
  ),
});

function toolResult(data: unknown, isError = false) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data as Record<string, unknown>,
    isError,
  };
}

export function createServer(): McpServer {
  const server = new McpServer({ name: 'agentship', version: VERSION });

  server.registerTool(
    'detect_project',
    {
      description:
        'Detect a React Native or Flutter app and normalize it to the internal project model.',
      inputSchema: z.object({ projectRoot: z.string() }),
    },
    async ({ projectRoot }) => toolResult(await detectProject(projectRoot)),
  );

  server.registerTool(
    'extract_design',
    {
      description:
        'Extract design tokens from static project files. An optional background replaces the generated background only.',
      inputSchema: z.object({
        projectRoot: z.string(),
        backgroundPath: z.string().optional(),
      }),
    },
    async ({ projectRoot, backgroundPath }) =>
      toolResult(await extractProjectDesign(projectRoot, backgroundPath)),
  );

  server.registerTool(
    'preflight',
    {
      description: 'Run the rejection-risk linter. Blockers cannot be acknowledged. Warnings can.',
      inputSchema: z.object({
        projectRoot: z.string(),
        stores: z.array(store),
        locales: z.array(z.string()),
      }),
    },
    async ({ projectRoot, stores, locales }) =>
      toolResult(await runPreflight({ projectRoot, stores: stores as Store[], locales })),
  );

  server.registerTool(
    'render_screenshots',
    {
      description:
        'Render store screenshots at the snapshot pixel sizes from captures and design tokens.',
      inputSchema: z.object({
        projectRoot: z.string(),
        stores: z.array(store),
        captures: z.array(
          z.object({
            id: z.string(),
            path: z.string(),
            locale: z.string(),
            captionSharedFrom: z.string().optional(),
          }),
        ),
        captions: z.array(
          z.object({
            locale: z.string(),
            captureId: z.string(),
            headline: z.string(),
            subhead: z.string(),
          }),
        ),
      }),
    },
    async (input) =>
      toolResult(
        await runRenderScreenshots({
          projectRoot: input.projectRoot,
          stores: input.stores as Store[],
          captures: input.captures,
          captions: input.captions,
        }),
      ),
  );

  server.registerTool(
    'render_feature_graphic',
    {
      description:
        'Render the Google Play feature graphic at the snapshot size. This does not render screenshots.',
      inputSchema: z.object({
        projectRoot: z.string(),
        locale: z.string(),
        headline: z.string(),
        subhead: z.string().optional(),
      }),
    },
    async (input) => toolResult(await runRenderFeature(input)),
  );

  server.registerTool(
    'build_metadata',
    {
      description:
        "Draft listing copy from the project description or sourceText. Empty grounding is a blocker. Apple what's new is omitted unless changelog is set.",
      inputSchema: z.object({
        projectRoot: z.string(),
        locales: z.array(z.string()),
        stores: z.array(store),
        sourceText: z.string().optional(),
        changelog: z.string().optional(),
      }),
    },
    async (input) =>
      toolResult(
        await runBuildMetadata({
          projectRoot: input.projectRoot,
          locales: input.locales,
          stores: input.stores as Store[],
          sourceText: input.sourceText,
          changelog: input.changelog,
        }),
      ),
  );

  server.registerTool(
    'map_store_differences',
    {
      description:
        'Project neutral privacy practices onto Apple and Google using the snapshot data-type map. Verified rows project both ways. Unverified rows warn and do not block. A data type with no row blocks, and the message names it.',
      inputSchema: z.object({
        practices: z.array(practice),
        encryptionInTransit: z.boolean().optional(),
        deletionMechanism: z.boolean().optional(),
        projectRoot: z.string().optional(),
      }),
    },
    async (input) =>
      toolResult(
        runMapDifferences({
          practices: input.practices as DataPractice[],
          encryptionInTransit: input.encryptionInTransit,
          deletionMechanism: input.deletionMechanism,
          projectRoot: input.projectRoot,
        }),
      ),
  );

  server.registerTool(
    'seal_packet',
    {
      description:
        'Write a versioned submission packet and copy sheet. Set confirmCopy and confirmPrivacy only after the user has agreed to the exact draft. A packet with blockers is saved as a draft and is not submittable. Set privacyAnswersEntered only after the human has entered the Apple nutrition label. That records an attestation and does not write the label. policyAnswers for age rating, Play content rating, agreements, export compliance, and category are stored on the packet and are not posted. Category stays unsent until confirmed.',
      inputSchema: z.object({
        projectRoot: z.string(),
        stores: z.array(store),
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
    async (input) =>
      toolResult(
        await runSeal({
          ...input,
          stores: input.stores as Store[],
        }),
      ),
  );

  server.registerTool(
    'open_review',
    {
      description:
        'Write a self-contained review.html for a packet in its directory and return the local path and file:// URL. Drafts are rendered and marked NOT SUBMITTABLE. This does not start a server, open a browser, or contact a store. The page cannot record approval.',
      inputSchema: z.object({ packetId: z.string() }),
    },
    async ({ packetId }) => toolResult(runOpenReview(packetId)),
  );

  server.registerTool(
    'record_review_decision',
    {
      description:
        'Record a human approved or rejected decision for one packet content hash. The decision is stored with a timestamp and counts only for that exact hash. A later change to the packet voids it. The file:// review page cannot call this tool.',
      inputSchema: z.object({
        packetId: z.string(),
        decision: z.enum(['approved', 'rejected']),
        packetHash: z.string().min(1),
      }),
    },
    async (input) =>
      toolResult(
        runRecordReviewDecision({
          packetId: input.packetId,
          decision: input.decision,
          packetHash: input.packetHash,
        }),
      ),
  );

  server.registerTool(
    'submit',
    {
      description:
        'Dry-run a sealed packet by default. A store write happens only when dryRun is false, confirmSubmit is true, record_review_decision approved the current packet hash, and store credentials are in the environment. Otherwise the result is needs_human or sealed and executed is empty.',
      inputSchema: z.object({
        packetId: z.string(),
        stores: z.array(store),
        dryRun: z.boolean().default(true),
        confirmSubmit: z.boolean().default(false),
        buildId: z.string().optional(),
        playVersionCode: z.number().int().positive().optional(),
        playTrack: z.string().optional(),
        playBundlePath: z.string().optional(),
        playDataSafetyFiled: z.boolean().optional(),
        release: z.enum(['manual', 'automatic']).default('manual'),
      }),
    },
    async (input) =>
      toolResult(
        await runSubmit({
          packetId: input.packetId,
          stores: input.stores as Store[],
          dryRun: input.dryRun,
          confirmSubmit: input.confirmSubmit,
          release: input.release,
          buildId: input.buildId,
          playVersionCode: input.playVersionCode,
          playTrack: input.playTrack,
          playBundlePath: input.playBundlePath,
          playDataSafetyFiled: input.playDataSafetyFiled,
        }),
      ),
  );

  server.registerTool(
    'monitor',
    {
      description:
        'Read store status for a packet. Without credentials this does not invent a remote status. When a live submit recorded remote ids and credentials are present, it polls that version or track. AGENTSHIP_MOCK_STATES feeds a comma-separated Apple state script and skips the network.',
      inputSchema: z.object({
        packetId: z.string(),
        waitMs: z.number().int().nonnegative().optional(),
      }),
    },
    async ({ packetId, waitMs }) => {
      const budget = Math.min(waitMs ?? 0, 30 * 60 * 1000);
      const started = Date.now();
      let snapshot = await runMonitor(packetId);
      const waitingOnMock = Boolean(process.env.AGENTSHIP_MOCK_STATES);
      while (
        waitingOnMock &&
        budget > 0 &&
        Date.now() - started < budget &&
        snapshot.states.every((state) => !state.changed && !state.terminal)
      ) {
        const slice = Math.min(250, budget - (Date.now() - started));
        if (slice <= 0) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, slice));
        snapshot = await runMonitor(packetId);
      }
      return toolResult(snapshot);
    },
  );

  server.registerTool(
    'get_packet',
    {
      description: 'Read a saved packet and the latest status events without polling the store.',
      inputSchema: z.object({ packetId: z.string() }),
    },
    async ({ packetId }) => toolResult(getPacket(packetId)),
  );

  server.registerTool(
    'explain_store_error',
    {
      description:
        'Translate a store error or rejection into a change list. Unknown messages stay unknown.',
      inputSchema: z.object({
        store,
        rawText: z.string(),
        code: z.string().optional(),
        packetId: z.string().optional(),
      }),
    },
    async (input) => toolResult(runExplain(input)),
  );

  server.registerTool(
    'rescue',
    {
      description:
        'Apply a metadata, asset, or privacy rejection to a new child packet. A build or human action creates no child. The fourth attempt for the same store version returns rescue.limit. Rescue never submits. The child needs a fresh review approval of its own packet hash. Set confirmCopy and confirmPrivacy only after the user agrees.',
      inputSchema: z.object({
        packetId: z.string(),
        store,
        rawText: z.string(),
        confirmCopy: z.boolean(),
        confirmPrivacy: z.boolean(),
      }),
    },
    async (input) => toolResult(await runRescue(input)),
  );

  server.registerTool(
    'export_launch_kit',
    {
      description:
        'Export a local Launch Kit only when every targeted store is approved or released. in_review, submitted, unknown, and a sealed packet with no status return launch_kit.not_approved and write nothing. This does not contact a store, does not post, and does not mark the packet approved.',
      inputSchema: z.object({ packetId: z.string() }),
    },
    async ({ packetId }) => {
      try {
        return toolResult(await runExportLaunchKit(packetId));
      } catch (error) {
        if (error instanceof LaunchKitRefusal) {
          return toolResult({ error: error.code, message: error.message }, true);
        }
        throw error;
      }
    },
  );

  return server;
}
