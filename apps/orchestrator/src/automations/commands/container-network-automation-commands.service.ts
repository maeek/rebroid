import { ConflictException, Injectable, Optional } from '@nestjs/common';
import { z } from 'zod';
import { normalizeIpv4Cidr } from '@rebroid/core/firewall/policy';
import { errorBody } from '../../common/errors/error-body';
import {
  AutomationEgressRoutesService,
  setEgressGatewayCommand,
} from '../egress/automation-egress-routes.service';
import {
  AutomationCommandContext,
  AutomationCommandDefinition,
  defineAutomationCommand,
} from './automation-command.types';

const cidrSchema = z.object({
  cidr: z
    .string()
    .min(1)
    .max(64)
    .transform((value, context) => {
      const normalized = normalizeIpv4Cidr(value);
      if (!normalized) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'CIDR must be an IPv4 address or CIDR.',
        });
        return z.NEVER;
      }
      return normalized;
    }),
});

const restrictionsSchema = z.object({
  enabled: z.boolean(),
});

const egressGatewaySchema = z
  .object({
    gateway: z
      .string()
      .trim()
      .min(1, 'Choose an egress gateway or Direct.')
      .max(128)
      .nullable()
      .describe('Egress gateway name or ID. null routes the device Direct.'),
    waitForExitIpChange: z
      .boolean()
      .default(false)
      .describe(
        'Wait until the exit IP differs from the one before the switch.',
      ),
  })
  .refine((input) => !(input.waitForExitIpChange && input.gateway === null), {
    message: 'Waiting for a new exit IP needs an egress gateway.',
    path: ['waitForExitIpChange'],
  });

const requireManagedApp = (app: AutomationCommandContext['app']) => {
  if (app.kind === 'external')
    throw new ConflictException(
      errorBody('conflict', 'This operation requires a managed device.', {
        statusCode: 409,
      }),
    );
  return app;
};

@Injectable()
export class ContainerNetworkAutomationCommandsService {
  constructor(
    @Optional()
    private readonly egressRoutes?: AutomationEgressRoutesService,
  ) {}

  list(): AutomationCommandDefinition[] {
    return [
      defineAutomationCommand({
        uses: 'container.network.allowCidr',
        label: 'Allow CIDR',
        description:
          'Adds a CIDR to the selected app container network allowlist.',
        requiredPermissions: ['automations:manage-network'],
        schema: cidrSchema,
        execute: async ({ cidr }, { app, networkPolicy }) => {
          const managed = requireManagedApp(app);
          const updated = await networkPolicy.changeAllowedCidr(app.id, {
            operation: 'add',
            cidr,
          });
          managed.networkPolicyAllowCidrs = updated.networkPolicyAllowCidrs;
          return { summary: `Allowed ${cidr}.` };
        },
      }),
      defineAutomationCommand({
        uses: 'container.network.removeAllowedCidr',
        label: 'Remove allowed CIDR',
        description:
          'Removes a CIDR from the selected app container network allowlist.',
        requiredPermissions: ['automations:manage-network'],
        schema: cidrSchema,
        execute: async ({ cidr }, { app, networkPolicy }) => {
          const managed = requireManagedApp(app);
          const updated = await networkPolicy.changeAllowedCidr(app.id, {
            operation: 'remove',
            cidr,
          });
          managed.networkPolicyAllowCidrs = updated.networkPolicyAllowCidrs;
          return { summary: `Removed allowed CIDR ${cidr}.` };
        },
      }),
      defineAutomationCommand({
        uses: 'container.network.clearAllowedCidrs',
        label: 'Clear allowed CIDRs',
        description:
          'Clears all custom CIDRs from the selected app container network allowlist.',
        requiredPermissions: ['automations:manage-network'],
        schema: z.object({}),
        execute: async (_input, { app, networkPolicy }) => {
          const managed = requireManagedApp(app);
          await networkPolicy.updateNetworkPolicy(app.id, {
            networkPolicyAllowCidrs: [],
          });
          managed.networkPolicyAllowCidrs = '[]';
          return { summary: 'Cleared allowed CIDRs.' };
        },
      }),
      defineAutomationCommand({
        uses: 'container.network.setRestrictions',
        label: 'Set network restrictions',
        description:
          'Enables or disables Rebroid network restrictions for the selected app container.',
        requiredPermissions: ['automations:manage-network'],
        schema: restrictionsSchema,
        execute: async ({ enabled }, { app, networkPolicy }) => {
          const managed = requireManagedApp(app);
          await networkPolicy.updateNetworkPolicy(app.id, {
            networkPolicyEnabled: enabled,
          });
          managed.networkPolicyEnabled = enabled;
          return {
            summary: `Network restrictions ${enabled ? 'enabled' : 'disabled'}.`,
          };
        },
      }),
      defineAutomationCommand({
        uses: 'container.network.resetPolicy',
        label: 'Reset network policy',
        description:
          'Restricts the app to approved destinations and clears custom allowlist CIDRs.',
        requiredPermissions: ['automations:manage-network'],
        schema: z.object({}),
        execute: async (_input, { app, networkPolicy }) => {
          const managed = requireManagedApp(app);
          await networkPolicy.updateNetworkPolicy(app.id, {
            networkPolicyEnabled: true,
            networkPolicyAllowCidrs: [],
            networkPolicyAllowInternet: false,
          });
          managed.networkPolicyEnabled = true;
          managed.networkPolicyAllowCidrs = '[]';
          managed.networkPolicyAllowInternet = false;
          return { summary: 'Network policy reset.' };
        },
      }),
      defineAutomationCommand({
        uses: setEgressGatewayCommand,
        label: 'Set egress gateway',
        description:
          'Routes the selected app container through an egress gateway, or Direct, until the run ends. The previous route is restored when the run finishes, is canceled or is recovered after a restart.',
        requiredPermissions: [
          'automations:manage-network',
          'applications:use-egress-gateways',
        ],
        schema: egressGatewaySchema,
        outputs: [
          {
            key: 'gatewayName',
            label: 'Gateway',
            type: 'string',
            description: 'Name of the gateway, or an empty value for Direct.',
          },
          {
            key: 'exitIp',
            label: 'Exit IP',
            type: 'string',
            description:
              'Exit IP through the gateway, when the step waited for it to change.',
          },
        ],
        editor: {
          inputDefaults: { gateway: null, waitForExitIpChange: false },
        },
        execute: async (
          { gateway, waitForExitIpChange },
          { app, runId, abortSignal, aiDriven },
        ) => {
          const managed = requireManagedApp(app);
          if (!this.egressRoutes || !runId)
            throw new ConflictException(
              errorBody(
                'conflict',
                'Egress gateway switches run only inside a workflow run.',
                { statusCode: 409 },
              ),
            );
          const route = await this.egressRoutes.setRunRoute({
            runId,
            deviceId: managed.id,
            gateway,
            waitForExitIpChange,
            aiDriven: aiDriven === true,
            signal: abortSignal,
          });
          managed.egressGatewayId = route.gatewayId;
          const exit = route.exitIp
            ? ` Exit IP ${route.exitIp}${route.exitCountry ? ` (${route.exitCountry})` : ''}.`
            : '';
          return {
            summary: route.gatewayName
              ? `Routed through ${route.gatewayName}.${exit}`
              : 'Routed Direct.',
            data: {
              gatewayId: route.gatewayId,
              gatewayName: route.gatewayName,
              state: route.state,
              exitIp: route.exitIp,
              exitCountry: route.exitCountry,
            },
          };
        },
      }),
    ];
  }
}
