import type { AgentPack, AgentPackInput } from './pack-types';
import { SDK_VERSION } from './sdk-version';

/** Attach the declared SDK version and return a typed pack object. */
export function defineAgentPack(pack: AgentPackInput): AgentPack {
  return {
    ...pack,
    sdkVersion: pack.sdkVersion ?? SDK_VERSION,
  };
}