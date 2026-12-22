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
        'Opens the Android quick settings panel using the native status bar/viewer control. Use this for quick settings tiles instead of screen.swipe.',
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
      uses: 'screen.capture',
      label: 'Screenshot',
      description: 'Captures a PNG screenshot artifact.',
      requiredPermissions: ['automations:run'],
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
      execute: async (_input, { app, adb, abortSignal }) => {
        const { mimeType, capturedAt, dataUrl } = await adb.screenshot(
          app,
          abortSignal,
        );
        return {
          summary: 'Screenshot captured.',
          data: { mimeType, capturedAt, dataUrl },
        };
      },
    }),
  ];
