import { createRequire } from 'node:module';
import { McpServer } from '@modelcontextprotocol/server';
import { registerBuildMetadata } from './tools/build_metadata.js';
import { registerCaptureScreenshots } from './tools/capture_screenshots.js';
import { registerDetectProject } from './tools/detect_project.js';
import { registerExplainStoreError } from './tools/explain_store_error.js';
import { registerExportLaunchKit } from './tools/export_launch_kit.js';
import { registerExtractDesign } from './tools/extract_design.js';
import { registerGeneratePrivacyPolicy } from './tools/generate_privacy_policy.js';
import { registerGetPacket } from './tools/get_packet.js';
import { registerMapStoreDifferences } from './tools/map_store_differences.js';
import { registerMonitor } from './tools/monitor.js';
import { registerOpenReview } from './tools/open_review.js';
import { registerPreflight } from './tools/preflight.js';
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
  const server = new McpServer({ name: 'agentship', version: VERSION });
  registerDetectProject(server);
  registerExtractDesign(server);
  registerPreflight(server);
  registerRenderScreenshots(server);
  registerRenderFeatureGraphic(server);
  registerCaptureScreenshots(server);
  registerBuildMetadata(server);
  registerMapStoreDifferences(server);
  registerGeneratePrivacyPolicy(server);
  registerSealPacket(server);
  registerOpenReview(server);
  registerRecordReviewDecision(server);
  registerSubmit(server);
  registerMonitor(server);
  registerVerify(server);
  registerGetPacket(server);
  registerExplainStoreError(server);
  registerRescue(server);
  registerExportLaunchKit(server);
  return server;
}
