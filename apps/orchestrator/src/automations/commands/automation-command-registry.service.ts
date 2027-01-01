import type { AutomationCommand } from '@rebroid/core/contracts/automations';
import { isRecord } from '../../common/object-record';
import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { z, ZodError, toJSONSchema } from 'zod';
import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';
import {
  AutomationCommandContext,
  AutomationCommandDefinition,
} from './automation-command.types';
import {
  buildCommandEditorMetadata,
  normalizeCommandOutputs,
} from '@rebroid/core/automation/command-registry';
import { createAndroidActivityAutomationCommands } from './android-activity-automation-commands';
import { createAndroidAppAutomationCommands } from './android-app-automation-commands';
import { createAndroidDeviceControlAutomationCommands } from './android-device-control-automation-commands';
import { createAndroidDevicePackageTextAutomationCommands } from './android-device-package-text-automation-commands';
import { createAndroidDeviceShellAutomationCommands } from './android-device-shell-automation-commands';
import { createAndroidFileAutomationCommands } from './android-file-automation-commands';
import { createAndroidInputAutomationCommands } from './android-input-automation-commands';
import { createAndroidInspectionAutomationCommands } from './android-inspection-automation-commands';
import { isManagementStep } from '@rebroid/core/automation/management/action';
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step';
import { AiAutomationCommandsService } from './ai-automation-commands.service';
import { createContainerAutomationCommands } from './container-automation-commands';
import { ContainerNetworkAutomationCommandsService } from './container-network-automation-commands.service';
import { GenericAutomationCommandsService } from './generic-automation-commands.service';
import { RedroidRuntimeConfigService } from '../../config/redroid-runtime-config.service';
import type { PermissionId } from '@rebroid/core/access/permissions';
import { stepOn } from '@rebroid/core/automation/step-on';
import type {
  TargetCapability,
  WorkflowTargetKind,
} from '@rebroid/core/automation/target-capabilities';
import { createDesktopInputAutomationCommands } from './desktop-input-automation-commands';
import { createMachineAutomationCommands } from './machine-automation-commands';

// Free-form Android shell runs as root in the device. In a privileged container that reaches the host.
const deviceRootPermission: PermissionId = 'automations:run-adb-shell';

/** A command that is no longer known was one of managed Android devices. */
const unknownCommandNeeds: readonly TargetCapability[] = ['android-system'];

@Injectable()
export class AutomationCommandRegistryService implements OnModuleInit {
  private readonly commands = new Map<string, AutomationCommandDefinition>();

  constructor(
    private readonly networkCommands: ContainerNetworkAutomationCommandsService,
    private readonly genericCommands: GenericAutomationCommandsService,
    private readonly aiCommands: AiAutomationCommandsService,
    private readonly redroid: RedroidRuntimeConfigService,
  ) {}

  onModuleInit() {
    this.register([
      ...createAndroidDeviceControlAutomationCommands(),
      ...createAndroidDevicePackageTextAutomationCommands(),
      ...createAndroidDeviceShellAutomationCommands(),
      ...createAndroidAppAutomationCommands(),
      ...createAndroidActivityAutomationCommands(),
      ...createAndroidInspectionAutomationCommands(),
      ...createAndroidInputAutomationCommands(),
      ...createAndroidFileAutomationCommands(),
      ...createDesktopInputAutomationCommands(),
      ...createMachineAutomationCommands(),
      ...createContainerAutomationCommands(),
      ...this.networkCommands.list(),
      ...this.genericCommands.list(),
      ...this.aiCommands.list(),
    ]);
  }

  register(commands: AutomationCommandDefinition[]) {
    for (const command of commands) {
      if (this.commands.has(command.uses)) {
        throw new Error(`Duplicate automation command "${command.uses}".`);
      }
      this.commands.set(command.uses, command);
    }
  }

  listCommands(): AutomationCommand[] {
    const privileged = this.redroid.privileged;
    return [...this.commands.values()]
      .map(
        ({
          uses,
          label,
          description,
          requiredPermissions,
          losesData,
          on,
          feature,
          needs,
          outputs,
          editor,
        }) => {
          const inputSchema = this.inputSchemaFor(uses);

          return {
            uses,
            label,
            description,
            requiredPermissions,
            administratorOnly:
              privileged && requiredPermissions.includes(deviceRootPermission),
            ...(losesData && { losesData }),
            ...(on && { on }),
            ...(feature && { feature }),
            needs: [...needs],
            inputSchema,
            outputs: normalizeCommandOutputs(outputs),
            editor: buildCommandEditorMetadata(inputSchema, editor),
          };
        },
      )
      .sort((left, right) => left.uses.localeCompare(right.uses));
  }

  inputSchemaFor(uses: string) {
    return normalizeDefaultedJsonSchemaRequired(
      toJSONSchema(this.get(uses).schema, {
        unrepresentable: 'any',
      }) as Record<string, unknown>,
    );
  }

  normalizeInput(
    uses: string,
    input: Record<string, unknown>,
    boundFields: string[] = [],
  ) {
    const schema = this.get(uses).schema;
    const literalSchema =
      schema instanceof z.ZodObject && boundFields.length
        ? z.strictObject(
            Object.fromEntries(
              Object.entries(schema.shape).filter(
                ([key]) => !boundFields.includes(key),
              ),
            ),
          )
        : schema;
    try {
      return literalSchema.parse(input) as Record<string, unknown>;
    } catch (error) {
      if (error instanceof ZodError) {
        throw new BadRequestException(
          `Invalid input for ${uses}: ${error.issues.map((issue) => issue.message).join(', ')}`,
        );
      }
      throw error;
    }
  }

  /** What a command uses of its target. Management steps and runs of other workflows use nothing of it. */
  readonly needsOf = (uses: string): readonly TargetCapability[] =>
    isManagementStep(uses) || uses === workflowRunUses
      ? []
      : (this.commands.get(uses)?.needs ?? unknownCommandNeeds);

  /** Whether what the command changes on a target can be gone for good. */
  readonly losesDataOn = (uses: string, kind: WorkflowTargetKind): boolean => {
    const command = this.commands.get(uses);
    return Boolean(command && stepOn(command, kind).losesData);
  };

  outputsFor(uses: string) {
    return normalizeCommandOutputs(this.get(uses).outputs);
  }

  async execute(
    uses: string,
    input: Record<string, unknown>,
    context: AutomationCommandContext & TargetAdapters,
  ) {
    const command = this.get(uses);
    return command.execute(command.schema.parse(input), context);
  }

  private get(uses: string) {
    const command = this.commands.get(uses);
    if (!command) {
      throw new BadRequestException(
        `Unsupported automation command "${uses}".`,
      );
    }
    return command;
  }
}

const normalizeDefaultedJsonSchemaRequired = (
  schema: unknown,
): Record<string, unknown> => {
  const normalized = normalizeJsonSchemaNode(schema);
  return isRecord(normalized) ? normalized : {};
};

const normalizeJsonSchemaNode = (schema: unknown): unknown => {
  if (Array.isArray(schema)) {
    return schema.map((item) => normalizeJsonSchemaNode(item));
  }
  if (!isRecord(schema)) {
    return schema;
  }

  const normalized = Object.fromEntries(
    Object.entries(schema).map(([key, value]) => [
      key,
      normalizeJsonSchemaNode(value),
    ]),
  );
  if (!isRecord(normalized.properties)) {
    return normalized;
  }

  const defaultedProperties = new Set(
    Object.entries(normalized.properties)
      .filter(
        ([, propertySchema]) =>
          isRecord(propertySchema) &&
          Object.prototype.hasOwnProperty.call(propertySchema, 'default'),
      )
      .map(([propertyName]) => propertyName),
  );
  if (defaultedProperties.size === 0 || !Array.isArray(normalized.required)) {
    return normalized;
  }

  return {
    ...normalized,
    required: normalized.required.filter(
      (propertyName) =>
        typeof propertyName !== 'string' ||
        !defaultedProperties.has(propertyName),
    ),
  };
};
