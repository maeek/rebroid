import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiTags,
  ApiBody,
  ApiOkResponse,
  ApiMethodNotAllowedResponse,
  ApiCreatedResponse,
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger';
import { workflowTargetSchema } from '@rebroid/core/automation/targets';
import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AutomationOwnerDto } from '../dto/automation-request-target.dto';
import { WorkflowWebhooksRepository } from '../persistence/workflow-webhooks.repository';
import { WorkflowWebhooksService } from '../webhooks/workflow-webhooks.service';
import {
  webhookListenerSchema,
  listenerConfigSchema,
  allowedMethodsSchema,
  webhookExpirySchema,
  webhookSettingsSchema,
  listenerPatchSchema,
  parseWebhook,
} from '../webhooks/workflow-webhook';

const nameSchema = z.strictObject({ name: z.string().trim().min(1).max(120) });
const createSchema = nameSchema.extend({
  allowedMethods: allowedMethodsSchema.optional(),
  expiresAt: webhookExpirySchema.optional(),
});
const enabledSchema = z.strictObject({ enabled: z.boolean() });
const deliverySchema = z.strictObject({
  capability: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  method: z
    .enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])
    .optional(),
  raw: z.string().refine((value) => Buffer.byteLength(value) <= 65536),
  idempotencyKey: z
    .string()
    .regex(/^[\x21-\x7e]{1,128}$/)
    .optional(),
});

const responseListener = listenerConfigSchema.extend({
  target: workflowTargetSchema,
  id: z.uuid(),
  revision: z.number().int(),
  configuredSecrets: z.array(z.string()),
  needsReview: z.boolean().optional(),
});
const endpointSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  enabled: z.boolean(),
  allowedMethods: allowedMethodsSchema,
  expiresAt: webhookExpirySchema,
  listeners: z.array(responseListener),
  affectedWorkflows: z.array(z.string()).optional(),
});
const endpointSummarySchema = endpointSchema
  .omit({ listeners: true, allowedMethods: true })
  .extend({
    listenerCount: z.int().nonnegative(),
    lastTriggeredAt: z.iso.datetime().nullable(),
  });
const issuedSchema = z.object({
  endpoint: endpointSchema,
  capability: z.string(),
});
const outcomeSchema = z.object({
  targetDeviceId: z.string().optional(),
  target: workflowTargetSchema.optional(),
  reason: z.string().optional(),
  listenerId: z.uuid(),
  workflowId: z.string(),
  runId: z.uuid().optional(),
  status: z.enum([
    'queued',
    'target_busy',
    'invalid_inputs',
    'workflow_changed',
    'unavailable',
  ]),
});
const deliveryViewSchema = z.object({
  id: z.uuid(),
  createdAt: z.string(),
  outcomes: z.array(outcomeSchema),
});
const describeSchema = (schema: z.ZodType) =>
  z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    unrepresentable: 'throw',
  }) as import('@nestjs/swagger').SchemaObject;

const keyUnavailableResponse = {
  schema: describeSchema(
    z.object({
      statusCode: z.literal(503),
      code: z.literal('webhook_key_unavailable'),
      message: z.string(),
    }),
  ),
};

@ApiTags('workflow-webhooks')
@Controller('workflow-webhooks')
export class WorkflowWebhooksController {
  constructor(
    private readonly repo: WorkflowWebhooksRepository,
    private readonly service: WorkflowWebhooksService,
    private readonly features: FeatureFlagsService,
  ) {}
  @ApiOkResponse({ schema: describeSchema(endpointSchema.array()) })
  @Get()
  list(@Query() q: AutomationOwnerDto) {
    return this.repo.list(q.ownerUserId);
  }
  @ApiOkResponse({ schema: describeSchema(endpointSummarySchema.array()) })
  @Get('summaries')
  listSummaries(@Query() q: AutomationOwnerDto) {
    return this.repo.listSummaries(q.ownerUserId);
  }
  @ApiOkResponse({ schema: describeSchema(endpointSchema) })
  @Get(':id')
  get(@Query() q: AutomationOwnerDto, @Param('id') id: string) {
    return this.repo.get(q.ownerUserId, id);
  }
  @ApiBody({ schema: describeSchema(createSchema) })
  @ApiCreatedResponse({ schema: describeSchema(issuedSchema) })
  @ApiServiceUnavailableResponse(keyUnavailableResponse)
  @Post()
  @RequiresFeature('feature.workflows')
  create(@Query() q: AutomationOwnerDto, @Body() body: unknown) {
    const { name, ...settings } = parseWebhook(createSchema, body);
    return this.repo.create(q.ownerUserId, name, settings);
  }
  @ApiOkResponse({
    schema: describeSchema(z.object({ capability: z.string() })),
  })
  @HttpCode(200)
  @ApiServiceUnavailableResponse(keyUnavailableResponse)
  @Post(':id/copy-url')
  @RequiresFeature('feature.workflows')
  copyUrl(@Query() q: AutomationOwnerDto, @Param('id') id: string) {
    return this.repo.copyUrl(q.ownerUserId, id);
  }
  @ApiBody({ schema: describeSchema(nameSchema) })
  @ApiOkResponse({ schema: describeSchema(endpointSchema) })
  @Patch(':id/name')
  @RequiresFeature('feature.workflows')
  rename(
    @Query() q: AutomationOwnerDto,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.repo.rename(
      q.ownerUserId,
      id,
      parseWebhook(nameSchema, body).name,
    );
  }
  @ApiBody({ schema: describeSchema(webhookSettingsSchema) })
  @ApiOkResponse({ schema: describeSchema(endpointSchema) })
  @Patch(':id/settings')
  @RequiresFeature('feature.workflows')
  updateSettings(
    @Query() q: AutomationOwnerDto,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.repo.updateSettings(
      q.ownerUserId,
      id,
      parseWebhook(webhookSettingsSchema, body),
    );
  }
  @ApiBody({ schema: describeSchema(enabledSchema) })
  @ApiOkResponse({ schema: describeSchema(endpointSchema) })
  @Patch(':id')
  enable(
    @Query() q: AutomationOwnerDto,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { enabled } = parseWebhook(enabledSchema, body);
    if (enabled) this.features.assertEnabled('feature.workflows');
    return this.repo.setEnabled(q.ownerUserId, id, enabled);
  }
  @ApiOkResponse({ schema: describeSchema(z.object({ id: z.uuid() })) })
  @Delete(':id')
  remove(@Query() q: AutomationOwnerDto, @Param('id') id: string) {
    return this.repo.remove(q.ownerUserId, id);
  }
  @ApiCreatedResponse({ schema: describeSchema(issuedSchema) })
  @ApiServiceUnavailableResponse(keyUnavailableResponse)
  @Post(':id/rotate')
  @RequiresFeature('feature.workflows')
  rotate(@Query() q: AutomationOwnerDto, @Param('id') id: string) {
    return this.repo.rotate(q.ownerUserId, id);
  }
  @ApiBody({ schema: describeSchema(webhookListenerSchema) })
  @ApiCreatedResponse({ schema: describeSchema(endpointSchema) })
  @Post(':id/listeners')
  addListener(
    @Query() q: AutomationOwnerDto,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.addListener(
      q.ownerUserId,
      id,
      parseWebhook(webhookListenerSchema, body),
    );
  }
  @ApiBody({ schema: describeSchema(listenerPatchSchema) })
  @ApiOkResponse({ schema: describeSchema(endpointSchema) })
  @Patch(':id/listeners/:listenerId')
  updateListener(
    @Query() q: AutomationOwnerDto,
    @Param('id') id: string,
    @Param('listenerId') listenerId: string,
    @Body() body: unknown,
  ) {
    return this.service.updateListener(
      q.ownerUserId,
      id,
      listenerId,
      parseWebhook(listenerPatchSchema, body),
    );
  }
  @ApiOkResponse({ schema: describeSchema(endpointSchema) })
  @Delete(':id/listeners/:listenerId')
  removeListener(
    @Query() q: AutomationOwnerDto,
    @Param('id') id: string,
    @Param('listenerId') listenerId: string,
  ) {
    return this.repo.removeListener(q.ownerUserId, id, listenerId);
  }
  @ApiOkResponse({
    schema: describeSchema(
      deliveryViewSchema
        .extend({ endpointId: z.string(), endpointName: z.string() })
        .array(),
    ),
  })
  @Get('workflows/:workflowId/deliveries')
  workflowDeliveries(
    @Query() q: AutomationOwnerDto,
    @Param('workflowId') workflowId: string,
  ) {
    return this.repo.workflowDeliveries(q.ownerUserId, workflowId);
  }
  @ApiOkResponse({ schema: describeSchema(deliveryViewSchema.array()) })
  @Get(':id/deliveries')
  deliveries(@Query() q: AutomationOwnerDto, @Param('id') id: string) {
    return this.repo.deliveries(q.ownerUserId, id);
  }
  @ApiBody({ schema: describeSchema(deliverySchema) })
  @ApiCreatedResponse({
    schema: describeSchema(z.object({ deliveryId: z.uuid() })),
  })
  @ApiMethodNotAllowedResponse({
    schema: describeSchema(
      z.object({
        statusCode: z.literal(405),
        code: z.literal('webhook_method_not_allowed'),
        allowedMethods: allowedMethodsSchema,
      }),
    ),
  })
  @Post('deliver')
  deliver(@Body() body: unknown, @Req() request: FastifyRequest) {
    const { capability, raw, idempotencyKey, method } = parseWebhook(
      deliverySchema,
      body,
    );
    return this.service.deliver(
      capability,
      raw,
      idempotencyKey,
      request.id,
      method,
    );
  }
}
