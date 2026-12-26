import {
  type WorkspaceTemplateSettings,
  workspaceTemplateSettingsSchema,
} from '@rebroid/core/contracts/container-workspaces';
import { PRIVATE_NETWORK_CIDRS } from '@rebroid/core/firewall/policy';
import type { WorkspaceTemplate } from '../persistence/workspace-template.entity';
import type { WorkspaceNetwork } from '../runtime/workspace-policy';
import type { Caller } from '../scope/caller';
import { openEnvironment, sealEnvironment } from './template-environment';

/**
 * The columns that keep the settings of the template with this id. The gateway has one of its own, so that it is
 * stored once, and so has the environment, which may hold passwords.
 */
export const settingsColumns = (
  id: string,
  {
    network: { egressGatewayId, ...network },
    environment,
    ...settings
  }: WorkspaceTemplateSettings,
): Pick<
  WorkspaceTemplate,
  'egressGatewayId' | 'sealedEnvironment' | 'settings'
> => ({
  egressGatewayId,
  settings: JSON.stringify({ ...settings, network }),
  sealedEnvironment: sealEnvironment(id, environment),
});

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readSettings = (
  {
    settings,
    egressGatewayId,
  }: Pick<WorkspaceTemplate, 'egressGatewayId' | 'settings'>,
  environment: unknown,
): WorkspaceTemplateSettings | null => {
  const stored = parseJson(settings);
  if (!isRecord(stored) || !isRecord(stored.network)) return null;
  const parsed = workspaceTemplateSettingsSchema.safeParse({
    // Templates saved before this setting said the same of files both ways.
    downloads: stored.uploads,
    ...stored,
    environment,
    // Templates saved before this setting opened no more than their list.
    network: { allLocalNetworks: false, ...stored.network, egressGatewayId },
  });
  return parsed.success ? parsed.data : null;
};

/** Null for settings that this release cannot read, or whose environment the keyring does not open. */
export const settingsOf = (
  template: Pick<
    WorkspaceTemplate,
    'egressGatewayId' | 'id' | 'sealedEnvironment' | 'settings'
  >,
): WorkspaceTemplateSettings | null =>
  readSettings(
    template,
    openEnvironment(template.id, template.sealedEnvironment),
  );

/** What the containers may connect to, also without the keyring. Null for settings that this release cannot read. */
export const storedNetworkOf = (
  template: Pick<WorkspaceTemplate, 'egressGatewayId' | 'settings'>,
): WorkspaceTemplateSettings['network'] | null =>
  readSettings(template, [])?.network ?? null;

/** What the containers of a template may connect to. */
export const networkOf = ({
  network: { internet, localNetworks, allLocalNetworks, egressGatewayId },
}: Pick<WorkspaceTemplateSettings, 'network'>): WorkspaceNetwork => ({
  allowInternet: internet,
  allowCidrs: JSON.stringify(
    allLocalNetworks ? PRIVATE_NETWORK_CIDRS : localNetworks,
  ),
  egressGatewayId,
});

/** Whether a caller may see a template and start containers from it. */
export const isOffered = (
  { enabled, audience, groupIds }: WorkspaceTemplate,
  caller: Caller,
): boolean => {
  if (caller.scope === 'all') return true;
  if (!enabled) return false;
  return (
    audience === 'everyone' ||
    // An audience this release does not know is nobody, like a list without groups.
    (audience === 'groups' &&
      groupIds.some((id) => caller.groupIds?.includes(id)))
  );
};
