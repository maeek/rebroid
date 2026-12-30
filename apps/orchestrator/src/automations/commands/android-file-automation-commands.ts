import {
  filePushSchema,
  fileSchema,
} from './android-automation-command-schemas';
import {
  AutomationCommandDefinition,
  defineAutomationCommand,
} from './automation-command.types';

export const createAndroidFileAutomationCommands =
  (): AutomationCommandDefinition[] => [
    defineAutomationCommand({
      uses: 'android.pushFile',
      label: 'Push file',
      description: 'Writes base64 content to a device file.',
      requiredPermissions: ['automations:run'],
      losesData: true,
      needs: ['files'],
      schema: filePushSchema,
      execute: async ({ path, contentBase64 }, { files, abortSignal }) => {
        await files.push(path, contentBase64, abortSignal);
        return { summary: `Pushed file to ${path}.` };
      },
    }),
    defineAutomationCommand({
      uses: 'android.pullFile',
      label: 'Pull file',
      description: 'Reads a device file as base64 content.',
      requiredPermissions: ['automations:run'],
      needs: ['files'],
      schema: fileSchema,
      outputs: [
        {
          key: 'contentBase64',
          label: 'File content',
          type: 'string',
          description: 'Pulled file content encoded as base64.',
        },
        {
          key: 'path',
          label: 'Path',
          type: 'string',
          description: 'Device path read by the command.',
        },
        {
          key: 'sizeBytes',
          label: 'Size',
          type: 'number',
          description: 'Pulled file size in bytes.',
        },
      ],
      execute: async ({ path }, { files, abortSignal }) => {
        const result = await files.pull(path, abortSignal);
        return { summary: `Pulled file ${path}.`, data: result };
      },
    }),
    defineAutomationCommand({
      uses: 'android.deleteFile',
      label: 'Delete file',
      description: 'Deletes a device file.',
      requiredPermissions: ['automations:run'],
      losesData: true,
      needs: ['manage-files'],
      schema: fileSchema,
      execute: async ({ path }, { files, abortSignal }) => {
        await files.delete(path, abortSignal);
        return { summary: `Deleted ${path}.` };
      },
    }),
    defineAutomationCommand({
      uses: 'android.fileExists',
      label: 'File exists',
      description: 'Checks whether a device file exists.',
      requiredPermissions: ['automations:run'],
      needs: ['files'],
      schema: fileSchema,
      outputs: [
        {
          key: 'exists',
          label: 'Exists',
          type: 'boolean',
          description: 'Whether the file exists.',
        },
      ],
      execute: async ({ path }, { files, abortSignal }) => {
        const exists = await files.exists(path, abortSignal);
        return {
          summary: exists ? `${path} exists.` : `${path} does not exist.`,
          outcome: exists ? 'succeeded' : 'not_found',
          data: { exists },
        };
      },
    }),
    defineAutomationCommand({
      uses: 'android.listFiles',
      label: 'List files',
      description: 'Lists device files under a directory.',
      requiredPermissions: ['automations:run'],
      needs: ['files'],
      schema: fileSchema,
      outputs: [
        {
          key: 'files',
          label: 'Files',
          type: 'array',
          description: 'Files listed under the requested directory.',
        },
      ],
      execute: async ({ path }, { files, abortSignal }) => {
        const paths = await files.list(path, abortSignal);
        return {
          summary: `Listed ${paths.length} file(s).`,
          data: { files: paths },
        };
      },
    }),
  ];
