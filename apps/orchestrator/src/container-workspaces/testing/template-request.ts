import type {
  SaveWorkspaceTemplate,
  WorkspaceTemplateSettings,
} from '@rebroid/core/contracts/container-workspaces';

type Settings = Omit<WorkspaceTemplateSettings, 'network'>;

/** What a test says of a template. The rest is as in a plain one for everyone. */
export interface TemplateChanges extends Partial<
  Omit<SaveWorkspaceTemplate, 'settings'>
> {
  settings?: Partial<Settings> & {
    network?: Partial<WorkspaceTemplateSettings['network']>;
  };
}

export const templateRequest = ({
  settings: { network, ...settings } = {},
  ...template
}: TemplateChanges = {}): SaveWorkspaceTemplate => ({
  name: 'Work',
  description: '',
  enabled: true,
  image: { source: 'catalogue', id: 'browser' },
  home: 'kept',
  containersPerUser: 20,
  audience: 'everyone',
  groupIds: [],
  ...template,
  settings: {
    memoryMb: 2_048,
    cpus: 1,
    idleMinutes: null,
    clipboard: true,
    uploads: true,
    downloads: true,
    appArguments: '',
    environment: [],
    command: [],
    ...settings,
    network: {
      internet: true,
      localNetworks: [],
      allLocalNetworks: false,
      egressGatewayId: null,
      ...network,
    },
  },
});
