import { createRequire } from 'node:module';
import { McpServer } from '@modelcontextprotocol/server';
import { registerBuildMetadata } from './tools/build_metadata.js';
import { registerCaptureScreenshots } from './tools/capture_screenshots.js';
import { registerConfigureStoreCredentials } from './tools/configure_store_credentials.js';
import { registerDetectProject } from './tools/detect_project.js';
import { registerExplainStoreError } from './tools/explain_store_error.js';
import { registerExportDesignTokens } from './tools/export_design_tokens.js';
import { registerExportLaunchKit } from './tools/export_launch_kit.js';
import { registerExportVariantBoard } from './tools/export_variant_board.js';
import { registerExtractDesign } from './tools/extract_design.js';
import { registerGenerateCaptureFlow } from './tools/generate_capture_flow.js';
import { registerGeneratePrivacyPolicy } from './tools/generate_privacy_policy.js';
import { registerGenerateReport } from './tools/generate_report.js';
import { registerGetPacket } from './tools/get_packet.js';
import { registerImportDesignTokens } from './tools/import_design_tokens.js';
import { registerMapAppScreens } from './tools/map_app_screens.js';
import { registerMapStoreDifferences } from './tools/map_store_differences.js';
import { registerMonitor } from './tools/monitor.js';
import { registerOpenReview } from './tools/open_review.js';
import { registerPreflight } from './tools/preflight.js';
import { registerRecordCreativePick } from './tools/record_creative_pick.js';
import { registerPushDesignTokens } from './tools/push_design_tokens.js';
import { registerRecordReviewDecision } from './tools/record_review_decision.js';
import { registerRenderFeatureGraphic } from './tools/render_feature_graphic.js';
import { registerRenderScreenshots } from './tools/render_screenshots.js';
import { registerRescue } from './tools/rescue.js';
import { registerSealPacket } from './tools/seal_packet.js';
import { registerSubmit } from './tools/submit.js';
import { registerVerify } from './tools/verify.js';

const require = createRequire(import.meta.url);
const VERSION = (require('../package.json') as { version: string }).version;

export function createServer(): McpServer {
  const server = new McpServer(
    { name: 'agentship', version: VERSION },
    {
      instructions: [
        'AgentShip prepares an app for App Store and Google Play submission.',
        'Store API keys are optional but you must ask for them: when seal_packet or open_review returns storeAccess.ask, show the user the steps in storeAccess.guides for each store and ask whether they want to provide the keys. If they do, call configure_store_credentials. If they decline, continue with manual console steps.',
        'After seal_packet, tell the user about every actionPlan item: say what was fixed automatically, run the tool calls listed under agent, and walk the user through the steps listed under you.',
      ].join(' '),
    },
  );
  registerDetectProject(server);
  registerExtractDesign(server);
  registerPreflight(server);
  registerRenderScreenshots(server);
  registerRenderFeatureGraphic(server);
  registerCaptureScreenshots(server);
  registerGenerateCaptureFlow(server);
  registerBuildMetadata(server);
  registerMapStoreDifferences(server);
  registerGeneratePrivacyPolicy(server);
  registerGenerateReport(server);
  registerMapAppScreens(server);
  registerSealPacket(server);
  registerOpenReview(server);
  registerRecordReviewDecision(server);
  registerRecordCreativePick(server);
  registerPushDesignTokens(server);
  registerSubmit(server);
  registerMonitor(server);
  registerVerify(server);
  registerGetPacket(server);
  registerExplainStoreError(server);
  registerRescue(server);
  registerExportLaunchKit(server);
  registerExportDesignTokens(server);
  registerExportVariantBoard(server);
  registerImportDesignTokens(server);
  registerConfigureStoreCredentials(server);
  return server;
}
