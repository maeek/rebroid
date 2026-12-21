export type FeatureFlagControl = 'runtime' | 'deployment';
export type FeatureDisablePolicy =
  'block_new' | 'drain_active' | 'stop_active' | 'restart_required';

export const featureOwners = [
  'automations',
  'network-policy',
  'container-images',
  'display',
  'android-apps',
  'virtual-machines',
  'docker',
] as const;

export interface FeatureFlagDefinition {
  /** The name used in support messages, such as "Needs Docker". */
  label: string;
  description: string;
  owner: (typeof featureOwners)[number];
  control: FeatureFlagControl;
  defaultEnabled: boolean;
  disablePolicy: FeatureDisablePolicy;
  lifecycle: 'permanent' | 'rollout';
  removalCondition: string | null;
  dependencies: readonly FeatureFlagKey[];
  conflicts: readonly FeatureFlagKey[];
}

const permanentRuntimeFlag = {
  control: 'runtime',
  lifecycle: 'permanent',
  removalCondition: null,
  dependencies: [],
  conflicts: [],
} as const;

const definitions = {
  'feature.docker': {
    ...permanentRuntimeFlag,
    label: 'Docker',
    description:
      'Docker administration pages for containers, images, networks and volumes, maintenance and image pulls.',
    owner: 'docker',
    defaultEnabled: true,
    disablePolicy: 'block_new',
  },
  'feature.android': {
    ...permanentRuntimeFlag,
    label: 'Android',
    description:
      'Managed devices, External devices and Android administration.',
    owner: 'android-apps',
    defaultEnabled: true,
    disablePolicy: 'stop_active',
    dependencies: ['feature.docker'],
  },
  'feature.ocr': {
    ...permanentRuntimeFlag,
    label: 'OCR',
    description: 'OCR-backed automation perception.',
    owner: 'automations',
    defaultEnabled: true,
    disablePolicy: 'block_new',
  },
  'feature.firewall': {
    ...permanentRuntimeFlag,
    label: 'Firewall',
    description: 'Host firewall policy enforcement.',
    owner: 'network-policy',
    defaultEnabled: true,
    disablePolicy: 'block_new',
  },
  'feature.egress-gateways': {
    ...permanentRuntimeFlag,
    label: 'Egress gateways',
    description:
      'Route device internet traffic through VPN containers on the host.',
    owner: 'network-policy',
    defaultEnabled: true,
    disablePolicy: 'block_new',
    dependencies: ['feature.firewall'],
  },
  'feature.image-builder': {
    ...permanentRuntimeFlag,
    label: 'Image builds',
    description: 'Custom and managed container image builds.',
    owner: 'container-images',
    defaultEnabled: true,
    disablePolicy: 'drain_active',
    dependencies: ['feature.docker'],
  },
  'feature.display-virtual': {
    ...permanentRuntimeFlag,
    label: 'Virtual displays',
    description: 'Extra virtual displays in the device viewer.',
    owner: 'display',
    defaultEnabled: false,
    disablePolicy: 'drain_active',
  },
  'feature.ai': {
    ...permanentRuntimeFlag,
    label: 'AI',
    description: 'AI providers, device-agent tasks, and workflow drafting.',
    owner: 'automations',
    defaultEnabled: false,
    disablePolicy: 'block_new',
  },
  'feature.workflows': {
    ...permanentRuntimeFlag,
    label: 'Workflows',
    description: 'Workflow editing, manual runs, and scheduled triggers.',
    owner: 'automations',
    defaultEnabled: true,
    disablePolicy: 'drain_active',
  },
  'feature.resource-quota': {
    ...permanentRuntimeFlag,
    label: 'Resource quotas',
    description: 'Per-user open device, CPU, memory, and session limits.',
    owner: 'android-apps',
    defaultEnabled: true,
    disablePolicy: 'block_new',
  },
  'feature.external-devices': {
    ...permanentRuntimeFlag,
    label: 'External devices',
    description:
      'Enrollment, viewer sessions, and automation for USB and TCP Android devices.',
    owner: 'android-apps',
    defaultEnabled: false,
    disablePolicy: 'stop_active',
    dependencies: ['feature.android'],
  },
  'feature.display-webrtc': {
    ...permanentRuntimeFlag,
    label: 'WebRTC streaming',
    description: 'Live viewer streaming over WebRTC.',
    owner: 'display',
    defaultEnabled: true,
    disablePolicy: 'drain_active',
  },
  'feature.virtual-machines': {
    ...permanentRuntimeFlag,
    label: 'Virtual machines',
    description:
      'Adds the Virtual machines pages to Administration and Machines. Hosts are added under Administration → Virtual machines → Hosts.',
    owner: 'virtual-machines',
    defaultEnabled: false,
    disablePolicy: 'block_new',
  },
} as const;

export type FeatureFlagKey = keyof typeof definitions;

/** The feature key of virtual machines, for code that gates on it. */
export const VIRTUAL_MACHINES_FEATURE =
  'feature.virtual-machines' satisfies FeatureFlagKey;
/** The feature key of the Docker administration pages. */
export const DOCKER_FEATURE = 'feature.docker' satisfies FeatureFlagKey;
/** The feature key of Managed devices, External devices and Android administration. */
export const ANDROID_FEATURE = 'feature.android' satisfies FeatureFlagKey;
export const featureFlagRegistry: Readonly<
  Record<FeatureFlagKey, FeatureFlagDefinition>
> = definitions;
export const featureFlagKeys = Object.keys(
  featureFlagRegistry,
) as FeatureFlagKey[];
export const featureFlagDefinitions = featureFlagKeys.map((key) => ({
  key,
  ...featureFlagRegistry[key],
}));

export const isFeatureFlagKey = (value: string): value is FeatureFlagKey =>
  Object.hasOwn(featureFlagRegistry, value);

export const defaultRuntimeFeatureFlagValues = (): Partial<
  Record<FeatureFlagKey, boolean>
> =>
  Object.fromEntries(
    featureFlagDefinitions
      .filter((definition) => definition.control === 'runtime')
      .map((definition) => [definition.key, definition.defaultEnabled]),
  );
