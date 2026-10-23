import { LaunchKitRefusal } from '../launch/kit.js';
import { PacketIntegrityError } from '../packet/integrity.js';

export function toolResult(data: unknown, isError = false) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data as Record<string, unknown>,
    isError,
  };
}

/** Turn a typed refusal into a tool error result; rethrow anything unexpected. */
export function toolFailure(error: unknown) {
  if (error instanceof LaunchKitRefusal || error instanceof PacketIntegrityError) {
    return toolResult({ error: error.code, message: error.message }, true);
  }
  throw error;
}
