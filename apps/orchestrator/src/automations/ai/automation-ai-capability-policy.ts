import {
  isDefaultAiCapability,
  isRoutedAiCapability,
  isSelectableAiCapability,
  type RoutedAiCapability,
} from '@rebroid/core/automation/ai-run';
import type { AutomationAiRunInput } from './automation-ai.types';
import type { AutomationCommandDto } from '../dto/automation-command.dto';

export type RoutedAiCapabilities = readonly AutomationCommandDto[];

const appNavigation = [
  'open',
  'launch',
  'start',
  'app',
  'apps',
  'drawer',
  'launcher',
  'otworz',
  'uruchom',
  'aplikacja',
  'aplikacje',
  'aplikacji',
];
const fileTerms = [
  'file',
  'files',
  'folder',
  'directory',
  'sdcard',
  'download',
  'downloads',
  'plik',
  'pliki',
  'pliku',
  'folderu',
  'katalog',
  'katalogu',
];
const networkTerms = [
  'network',
  'firewall',
  'cidr',
  'allowlist',
  'restrictions',
  'internet',
  'internetu',
  'siec',
  'sieci',
  'zapora',
  'zapory',
];
const clipboardTerms = ['clipboard', 'schowek', 'schowka', 'schowku'];

/** Words are compared without accents, but the Polish "ł" is a letter of its own and stays. */
const routingHints: Record<
  RoutedAiCapability,
  {
    terms: readonly string[];
    context?: readonly string[];
  }
> = {
  'vision.locate': {
    terms: [
      ...appNavigation,
      'find',
      'locate',
      'tap',
      'click',
      'label',
      'text',
      'ocr',
      'znajdz',
      'kliknij',
      'tekst',
    ],
  },
  'vision.observe': {
    terms: ['screen', 'observe', 'inspect', 'visible', 'ocr', 'ekran'],
  },
  'android.listPackages': {
    terms: [
      ...appNavigation,
      'package',
      'packages',
      'installed',
      'pakiet',
      'pakiety',
    ],
  },
  'android.getSetting': {
    terms: [
      'setting',
      'settings',
      'preference',
      'preferences',
      'ustawienie',
      'ustawienia',
    ],
  },
  'clipboard.read': { terms: clipboardTerms },
  'clipboard.write': {
    terms: ['set', 'write', 'copy', 'replace', 'clear', 'zapisz', 'skopiuj'],
    context: clipboardTerms,
  },
  'android.collapsePanels': {
    terms: ['collapse', 'dismiss', 'close', 'hide', 'zwin', 'zamknij'],
    context: ['panel', 'panels', 'quick settings', 'shade'],
  },
  'android.rotateDisplay': {
    terms: [
      'rotate',
      'rotation',
      'orientation',
      'portrait',
      'landscape',
      'obroc',
    ],
  },
  'android.fileExists': {
    terms: ['find', 'check', 'exists', 'verify', 'present', 'sprawdz'],
    context: fileTerms,
  },
  'android.listFiles': {
    terms: [
      'list',
      'show',
      'browse',
      'enumerate',
      'contents',
      'pokaz',
      'wypisz',
    ],
    context: fileTerms,
  },
  'android.pullFile': {
    terms: [
      'pull',
      'read',
      'export',
      'download',
      'retrieve',
      'pobierz',
      'odczytaj',
    ],
    context: fileTerms,
  },
  'android.pushFile': {
    terms: ['push', 'write', 'upload', 'save', 'import', 'zapisz', 'wgraj'],
    context: fileTerms,
  },
  'android.deleteFile': {
    terms: ['delete', 'remove', 'erase', 'unlink', 'usun'],
    context: fileTerms,
  },
  'android.network.allowCidr': {
    terms: ['allow', 'add', 'permit', 'dodaj', 'zezwol'],
    context: networkTerms,
  },
  'android.network.removeAllowedCidr': {
    terms: ['remove', 'revoke', 'delete', 'usun'],
    context: networkTerms,
  },
  'android.network.clearAllowedCidrs': {
    terms: ['clear', 'empty', 'wyczysc'],
    context: networkTerms,
  },
  'android.network.setRestrictions': {
    terms: [
      'set',
      'enable',
      'disable',
      'restrict',
      'unrestrict',
      'block',
      'unblock',
      'ustaw',
      'włacz',
      'wyłacz',
      'zablokuj',
      'odblokuj',
    ],
    context: networkTerms,
  },
  'android.network.resetPolicy': {
    terms: ['reset', 'restore', 'przywroc', 'zresetuj'],
    context: networkTerms,
  },
  'android.network.setEgressGateway': {
    terms: [
      'gateway',
      'egress',
      'vpn',
      'country',
      'exit',
      'route',
      'direct',
      'location',
      'kraj',
      'bramy',
    ],
    context: [...networkTerms, 'gateway', 'egress', 'vpn', 'country', 'bramy'],
  },
};

type RoutingRequest = {
  commands: readonly AutomationCommandDto[];
  goal: string;
  input: Pick<AutomationAiRunInput, 'capabilities'>;
};

/**
 * The tools offered for a goal: those that its words match, best first, or only
 * the defaults when they match none. The words are English and Polish, so a goal in
 * another language gets the defaults.
 */
export const routeCapabilities = (
  request: RoutingRequest,
): RoutedAiCapabilities => {
  const allowed = scoredCapabilities(request).filter(({ command }) =>
    commandAllowedForRun(request.input, command.uses),
  );
  const relevant = allowed.filter(({ score }) => score > 0);
  if (relevant.length === 0) {
    return allowed
      .map(({ command }) => command)
      .filter(({ uses }) => isDefaultAiCapability(uses));
  }
  return relevant
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.command.uses.localeCompare(right.command.uses),
    )
    .map(({ command }) => command);
};

/** Tools somebody may expect in a run that does not offer them, and why. */
export interface WithheldAiCapabilities {
  /** The step allows them, but the goal does not clearly ask for them. */
  unclear: string[];
  /** The goal asks for them, but the step does not allow them. */
  notAllowed: string[];
}

export const withheldCapabilities = (
  request: RoutingRequest,
  offered: RoutedAiCapabilities,
): WithheldAiCapabilities => {
  const withheld: WithheldAiCapabilities = { unclear: [], notAllowed: [] };
  for (const { command, score } of scoredCapabilities(request)) {
    const { uses } = command;
    if (offered.includes(command) || isDefaultAiCapability(uses)) continue;
    if (commandAllowedForRun(request.input, uses)) withheld.unclear.push(uses);
    else if (score > 0) withheld.notAllowed.push(uses);
  }
  return withheld;
};

const scoredCapabilities = ({ commands, goal }: RoutingRequest) => {
  const terms = new Set(
    goal
      .normalize('NFD')
      .toLowerCase()
      .replace(/\p{M}/gu, '')
      .match(/[\p{L}\p{N}]+/gu),
  );
  if (/(?:^|[\s"'(])\/[\p{L}\p{N}._-]/u.test(goal)) terms.add('file');
  return commands.flatMap((command) => {
    const { uses } = command;
    if (!isRoutedAiCapability(uses)) return [];
    return [{ command, score: scoreCapability(uses, terms) }];
  });
};

export const capabilityPrompt = (capabilities: RoutedAiCapabilities) => {
  if (capabilities.length === 0) return 'Available capabilities: none.';
  return [
    'Available typed capabilities for invoke_capability:',
    ...capabilities.map(
      (capability) =>
        `- ${capability.uses}: ${capability.description}; input=${JSON.stringify(capability.inputSchema)}`,
    ),
  ].join('\n');
};

/** Lets the agent name the tool it lacks when it has to give up. */
export const withheldPrompt = ({
  unclear,
  notAllowed,
}: WithheldAiCapabilities) => {
  if (!unclear.length && !notAllowed.length) return '';
  return [
    'Capabilities that this run does not offer and that cannot be invoked:',
    ...(unclear.length
      ? [`- The goal does not clearly ask for: ${unclear.join(', ')}`]
      : []),
    ...(notAllowed.length
      ? [`- The step does not allow: ${notAllowed.join(', ')}`]
      : []),
    'If the goal cannot be reached without one of them, finish blocked and name it.',
  ].join('\n');
};

export const commandAllowedForRun = (
  input: Pick<AutomationAiRunInput, 'capabilities'>,
  uses: string,
) =>
  isSelectableAiCapability(uses) &&
  (input.capabilities?.includes(uses) ?? isDefaultAiCapability(uses));

export const validatedEscalationCommand = (program: string, args: string[]) => {
  const safeToken = /^[a-zA-Z0-9._:/=-]+$/;
  if (!safeToken.test(program) || args.some((arg) => !safeToken.test(arg))) {
    return null;
  }
  if (program === 'settings' && args[0] === 'get' && args.length === 3) {
    return [program, ...args].join(' ');
  }
  if (program === 'getprop' && args.length <= 1) {
    return [program, ...args].join(' ');
  }
  if (program === 'dumpsys' && args.length === 1) {
    return [program, ...args].join(' ');
  }
  return null;
};

const scoreCapability = (
  uses: RoutedAiCapability,
  goalTerms: ReadonlySet<string>,
) => {
  const { terms, context } = routingHints[uses];
  if (context && !context.some((term) => goalTerms.has(term))) return 0;
  return terms.filter((term) => goalTerms.has(term)).length;
};
