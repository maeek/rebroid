import { createHash } from 'node:crypto';
import type { AutomationCommandOutcome } from '@rebroid/core/automation/command-registry';
import type {
  DeviceAgentAction,
  DeviceAgentDecision,
} from './core/device-decision';
import type { AutomationScreenObservation } from '../vision/automation-vision.types';

const SCREEN_MUTATING_COMMANDS = new Set([
  'android.adbShell',
  'screen.typeText',
  'android.key',
  'android.rotateDisplay',
  'clipboard.write',
  'android.collapsePanels',
  'android.expandQuickSettings',
  'android.launchPackage',
  'android.swipe',
  'screen.swipe',
  'android.tap',
  'screen.tap',
  'android.viewerCommand',
]);

export interface ResolvedAiAction {
  uses: string;
  input: Record<string, unknown>;
  screenMutating: boolean;
}

const screenAction = (
  uses: string,
  input: Record<string, unknown> = {},
): ResolvedAiAction => ({ uses, input, screenMutating: true });

const systemSurfaceCommands = {
  settings: 'android.openSystemSettings',
  quick_settings: 'android.expandQuickSettings',
  home: 'android.viewerCommand',
} as const;

export const permittedActionPrompt = (allowed: (uses: string) => boolean) => {
  const actions = [
    ['screen.tap', 'tap'],
    ['screen.swipe', 'swipe'],
    ['screen.typeText', 'input_text'],
    ['android.key', 'key'],
    ['android.launchPackage', 'launch_app'],
    ['flow.wait', 'wait'],
  ]
    .filter(([uses]) => allowed(uses))
    .map(([, type]) => type);
  const surfaces = Object.entries(systemSurfaceCommands)
    .filter(([, uses]) => allowed(uses))
    .map(([surface]) => surface);
  if (surfaces.length)
    actions.push(`open_system_surface (${surfaces.join(', ')})`);
  return `Available built-in actions: ${actions.join(', ') || 'none'}.`;
};

export const resolveActionCommand = (
  action: DeviceAgentAction,
  observation: Pick<AutomationScreenObservation, 'candidates'>,
): ResolvedAiAction | null => {
  switch (action.type) {
    case 'tap': {
      const point = action.candidateId
        ? candidateCenter(observation.candidates, action.candidateId)
        : action.point;
      return point ? screenAction('screen.tap', point) : null;
    }
    case 'swipe':
      return screenAction('screen.swipe', {
        start: action.start,
        end: action.end,
        durationMs: action.durationMs ?? 300,
      });
    case 'input_text':
      return screenAction('screen.typeText', { text: action.text });
    case 'key':
      return screenAction('android.key', { key: action.key });
    case 'launch_app':
      return screenAction('android.launchPackage', {
        packageName: action.packageName,
      });
    case 'open_system_surface':
      if (action.surface === 'home') {
        return screenAction(systemSurfaceCommands.home, { command: 'home' });
      }
      return screenAction(systemSurfaceCommands[action.surface]);
    case 'wait':
      return screenAction('flow.wait', { durationMs: action.durationMs });
    case 'invoke_capability':
      return {
        uses: action.uses,
        input: action.input,
        screenMutating: SCREEN_MUTATING_COMMANDS.has(action.uses),
      };
  }
};

export const outcomeAllowsEvidence = (outcome: AutomationCommandOutcome) =>
  outcome === 'succeeded' || outcome === 'not_found';

export const expectsScreenChange = (action: ResolvedAiAction) =>
  action.screenMutating &&
  action.uses !== 'flow.wait' &&
  action.uses !== 'clipboard.write';

export const screenFingerprint = (observation: AutomationScreenObservation) =>
  createHash('sha256')
    .update(
      observation.aiImage?.dataUrl ?? observation.markedImage?.dataUrl ?? '',
    )
    .digest('hex')
    .slice(0, 16);

const candidateCenter = (
  candidates: AutomationScreenObservation['candidates'],
  candidateId: string,
) => {
  const candidate = candidates.find((item) => item.id === candidateId);
  if (!candidate?.bounds) return null;
  return {
    x: clamp(candidate.bounds.left + candidate.bounds.width / 2),
    y: clamp(candidate.bounds.top + candidate.bounds.height / 2),
  };
};

const typedText = (decision: DeviceAgentDecision) => {
  if (decision.kind !== 'act') return undefined;
  const { action } = decision;
  if (action.type === 'input_text') return action.text;
  if (action.type !== 'invoke_capability') return undefined;
  const { text } = action.input;
  return typeof text === 'string' ? text : undefined;
};

/** The decision as history keeps it when the text the agent types may be a secret: with its length only. */
export const withoutTypedText = <Decision extends DeviceAgentDecision>(
  decision: Decision,
): Decision => {
  const text = typedText(decision);
  if (!text || decision.kind !== 'act') return decision;
  const hide = (value: string) =>
    value.replaceAll(text, `[${text.length} characters]`);
  return {
    ...decision,
    intent: hide(decision.intent),
    expectedOutcome: hide(decision.expectedOutcome),
  };
};

const clamp = (value: number) => Math.max(0, Math.min(1, value));
