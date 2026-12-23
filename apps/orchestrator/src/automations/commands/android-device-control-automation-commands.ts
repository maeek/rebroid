import { setTimeout as delay } from 'node:timers/promises';
import {
  emptyInputSchema,
  rotateSchema,
  screenshotSchema,
  viewerCommandSchema,
  waitSchema,
} from './android-automation-command-schemas';
import {
  AutomationCommandDefinition,
  defineAutomationCommand,
} from './automation-command.types';

export const createAndroidDeviceControlAutomationCommands =
  (): AutomationCommandDefinition[] => [
    defineAutomationCommand({
      uses: 'flow.wait',
      label: 'Wait',
      description: 'Pauses the automation for a fixed duration.',
      requiredPermissions: ['automations:run'],
      needs: [],
      schema: waitSchema,
      execute: async ({ durationMs }, { abortSignal }) => {
        await delay(durationMs, undefined, { signal: abortSignal });
        return { summary: `Waited ${durationMs}ms.` };
      },
    }),
    defineAutomationCommand({
      uses: 'android.viewerCommand',
      label: 'Viewer command',
      description: 'Sends a supported viewer control command.',
      requiredPermissions: ['automations:run'],
      needs: ['android'],
      schema: viewerCommandSchema,
      execute: async ({ command }, { android, abortSignal }) => {
        await android.viewerControl(command, abortSignal);
        return { summary: `Sent ${command}.` };
      },
    }),
    defineAutomationCommand({
      uses: 'android.expandQuickSettings',
      label: 'Expand quick settings',
      description:
        'Opens the Android quick settings panel using the native status bar/viewer control. Use this for quick settings tiles instead of screen.swipe.',
      requiredPermissions: ['automations:run'],
      needs: ['android'],
      schema: emptyInputSchema,
      execute: async (_input, { android, abortSignal }) => {
        await android.viewerControl('expand-settings', abortSignal);
        return { summary: 'Expanded quick settings.' };
      },
    }),
    defineAutomationCommand({
      uses: 'android.collapsePanels',
      label: 'Collapse panels',
      description: 'Closes the open Android system panel.',
      requiredPermissions: ['automations:run'],
      needs: ['android'],
      schema: emptyInputSchema,
      execute: async (_input, { android, abortSignal }) => {
        await android.viewerControl('collapse-panels', abortSignal);
        return { summary: 'Collapsed system panels.' };
      },
    }),
    defineAutomationCommand({
      uses: 'android.rotateDisplay',
      label: 'Rotate display',
      description: 'Sets the Android display orientation.',
      requiredPermissions: ['automations:run'],
      needs: ['android-system'],
      schema: rotateSchema,
      execute: async ({ orientation }, { androidSystem, abortSignal }) => {
        await androidSystem.rotateDisplay(orientation, abortSignal);
        return { summary: `Set display orientation to ${orientation}.` };
      },
    }),
    defineAutomationCommand({
      uses: 'screen.capture',
      label: 'Screenshot',
      description: 'Captures a PNG screenshot artifact.',
      requiredPermissions: ['automations:run'],
      needs: ['screen'],
      schema: screenshotSchema,
      outputs: [
        {
          key: 'mimeType',
          label: 'MIME type',
          type: 'string',
          description: 'Screenshot media type.',
          example: 'image/png',
        },
        {
          key: 'capturedAt',
          label: 'Captured at',
          type: 'string',
          description: 'Timestamp when the screenshot was captured.',
        },
        {
          key: 'dataUrl',
          label: 'Image data',
          type: 'string',
          description: 'Screenshot encoded as a data URL.',
        },
      ],
      execute: async (_input, { screen, abortSignal }) => {
        const { mimeType, capturedAt, dataUrl } =
          await screen.capture(abortSignal);
        return {
          summary: 'Screenshot captured.',
          data: { mimeType, capturedAt, dataUrl },
        };
      },
    }),
  ];
