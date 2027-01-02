import type { IConnectionsService, IInstancesService } from '../../../core/sdk';
import { connectedGoogleAccountLabel } from './google-account';

export const NO_PROPERTY_REASON = 'no_property';

/** Sets the agent waiting, which tells the owner. One that is paused or already waiting stays as it is. */
export async function waitForPropertyAccess(
  connections: IConnectionsService,
  instances: IInstancesService,
  instanceId: string,
  detail: (account: string) => string,
): Promise<void> {
  const account = await connectedGoogleAccountLabel(connections);
  const status = instances.get(instanceId)?.state.status;
  if (status === 'idle' || status === 'running') {
    instances.transitionState(instanceId, {
      status: 'waiting',
      reason: NO_PROPERTY_REASON,
      detail: detail(account),
    });
  }
}

export function tellPropertyRefused(
  connections: IConnectionsService,
  instances: IInstancesService,
  instanceId: string,
  property: string,
): Promise<void> {
  return waitForPropertyAccess(
    connections,
    instances,
    instanceId,
    (account) =>
      `Google refuses access to the Search Console property ${property}. Grant access to it in ${account}, or correct the property in the settings.`,
  );
}
