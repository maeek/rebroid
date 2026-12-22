import { screenshotCommand } from './screenshot-command';
import { setTimeout as delay } from 'node:timers/promises';
import {
  emptyInputSchema,
  rotateSchema,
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
      uses: 'android.wait',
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
      schema: viewerCommandSchema,
      execute: async ({ command }, { app, display, abortSignal }) => {
        await display.viewerControl(app, command, abortSignal);
        return { summary: `Sent ${command}.` };
      },
    }),
    defineAutomationCommand({
      uses: 'android.expandQuickSettings',
      label: 'Expand quick settings',
      description:
        'Opens the Android quick settings panel using the native status bar/viewer control. Use this for quick settings tiles instead of swipeNormalized.',
      requiredPermissions: ['automations:run'],
      schema: emptyInputSchema,
      execute: async (_input, { app, display, abortSignal }) => {
        await display.viewerControl(app, 'expand-settings', abortSignal);
        return { summary: 'Expanded quick settings.' };
      },
    }),
    defineAutomationCommand({
      uses: 'android.collapsePanels',
      label: 'Collapse panels',
      description: 'Closes the open Android system panel.',
      requiredPermissions: ['automations:run'],
      schema: emptyInputSchema,
      execute: async (_input, { app, display, abortSignal }) => {
        await display.viewerControl(app, 'collapse-panels', abortSignal);
        return { summary: 'Collapsed system panels.' };
      },
    }),
    defineAutomationCommand({
      uses: 'android.rotateDisplay',
      label: 'Rotate display',
      description: 'Sets the Android display orientation.',
      requiredPermissions: ['automations:run'],
      schema: rotateSchema,
      execute: async ({ orientation }, { app, adb, abortSignal }) => {
        await adb.rotateDisplay(app, orientation, abortSignal);
        return { summary: `Set display orientation to ${orientation}.` };
      },
    }),
    defineAutomationCommand({
      uses: 'android.screenshot',
      label: 'Screenshot',
      description: 'Captures a PNG screenshot artifact.',
      requiredPermissions: ['automations:run'],
      ...screenshotCommand('Screenshot captured.'),
    }),
  ];
