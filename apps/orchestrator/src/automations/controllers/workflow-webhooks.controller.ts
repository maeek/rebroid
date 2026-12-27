import {
  automationOwnerQuerySchema,
  type AutomationOwnerQuery,
} from '@rebroid/core/contracts/automations';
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
  ApiOkResponse,
  ApiMethodNotAllowedResponse,
  ApiCreatedResponse,
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger';
import {
  createWebhookListenerSchema,
  createWebhookSchema,
  deliverWebhookSchema,
  enableWebhookSchema,
  issuedWebhookSchema,
  removedWebhookSchema,
  renameWebhookSchema,
  updateWebhookListenerSchema,
  updateWebhookSettingsSchema,
  webhookCapabilitySchema,
  webhookDeliveryReceiptSchema,
  webhookDeliverySchema,
  webhookEndpointSchema,
  webhookEndpointSummarySchema,
  webhookKeyUnavailableSchema,
  webhookMethodNotAllowedSchema,
  workflowWebhookDeliverySchema,
  type CreateWebhook,
  type CreateWebhookListener,
  type DeliverWebhook,
  type EnableWebhook,
  type RenameWebhook,
  type UpdateWebhookListener,
  type UpdateWebhookSettings,
} from '@rebroid/core/contracts/workflow-webhooks';
import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { WorkflowWebhooksRepository } from '../persistence/workflow-webhooks.repository';
import { WorkflowWebhooksService } from '../webhooks/workflow-webhooks.service';

const keyUnavailable = { standardSchema: webhookKeyUnavailableSchema };

@ApiTags('workflow-webhooks')
@Controller('workflow-webhooks')
export class WorkflowWebhooksController {
  constructor(
    private readonly repo: WorkflowWebhooksRepository,
    private readonly service: WorkflowWebhooksService,
    private readonly features: FeatureFlagsService,
  ) {}
  @ApiOkResponse({ standardSchema: z.array(webhookEndpointSchema) })
  @Get()
  list(@Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery) {
    return this.repo.list(q.ownerUserId);
  }
  @ApiOkResponse({ standardSchema: z.array(webhookEndpointSummarySchema) })
  @Get('summaries')
  listSummaries(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
  ) {
    return this.repo.listSummaries(q.ownerUserId);
  }
  @ApiOkResponse({ standardSchema: webhookEndpointSchema })
  @Get(':id')
  get(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
  ) {
    return this.repo.get(q.ownerUserId, id);
  }
  @ApiCreatedResponse({ standardSchema: issuedWebhookSchema })
  @ApiServiceUnavailableResponse(keyUnavailable)
  @Post()
  @RequiresFeature('feature.workflows')
  create(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Body({ schema: createWebhookSchema }) body: CreateWebhook,
  ) {
    const { name, ...settings } = body;
    return this.repo.create(q.ownerUserId, name, settings);
  }
  @ApiOkResponse({ standardSchema: webhookCapabilitySchema })
  @HttpCode(200)
  @ApiServiceUnavailableResponse(keyUnavailable)
  @Post(':id/copy-url')
  @RequiresFeature('feature.workflows')
  copyUrl(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
  ) {
    return this.repo.copyUrl(q.ownerUserId, id);
  }
  @ApiOkResponse({ standardSchema: webhookEndpointSchema })
  @Patch(':id/name')
  @RequiresFeature('feature.workflows')
  rename(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
    @Body({ schema: renameWebhookSchema }) body: RenameWebhook,
  ) {
    return this.repo.rename(q.ownerUserId, id, body.name);
  }
  @ApiOkResponse({ standardSchema: webhookEndpointSchema })
  @Patch(':id/settings')
  @RequiresFeature('feature.workflows')
  updateSettings(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
    @Body({ schema: updateWebhookSettingsSchema }) body: UpdateWebhookSettings,
  ) {
    return this.repo.updateSettings(q.ownerUserId, id, body);
  }
  @ApiOkResponse({ standardSchema: webhookEndpointSchema })
  @Patch(':id')
  enable(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
    @Body({ schema: enableWebhookSchema }) body: EnableWebhook,
  ) {
    const { enabled } = body;
    if (enabled) this.features.assertEnabled('feature.workflows');
    return this.repo.setEnabled(q.ownerUserId, id, enabled);
  }
  @ApiOkResponse({ standardSchema: removedWebhookSchema })
  @Delete(':id')
  remove(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
  ) {
    return this.repo.remove(q.ownerUserId, id);
  }
  @ApiCreatedResponse({ standardSchema: issuedWebhookSchema })
  @ApiServiceUnavailableResponse(keyUnavailable)
  @Post(':id/rotate')
  @RequiresFeature('feature.workflows')
  rotate(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
  ) {
    return this.repo.rotate(q.ownerUserId, id);
  }
  @ApiCreatedResponse({ standardSchema: webhookEndpointSchema })
  @Post(':id/listeners')
  addListener(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
    @Body({ schema: createWebhookListenerSchema }) body: CreateWebhookListener,
  ) {
    return this.service.addListener(q.ownerUserId, id, body);
  }
  @ApiOkResponse({ standardSchema: webhookEndpointSchema })
  @Patch(':id/listeners/:listenerId')
  updateListener(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
    @Param('listenerId') listenerId: string,
    @Body({ schema: updateWebhookListenerSchema }) body: UpdateWebhookListener,
  ) {
    return this.service.updateListener(q.ownerUserId, id, listenerId, body);
  }
  @ApiOkResponse({ standardSchema: webhookEndpointSchema })
  @Delete(':id/listeners/:listenerId')
  removeListener(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
    @Param('listenerId') listenerId: string,
  ) {
    return this.repo.removeListener(q.ownerUserId, id, listenerId);
  }
  @ApiOkResponse({ standardSchema: z.array(workflowWebhookDeliverySchema) })
  @Get('workflows/:workflowId/deliveries')
  workflowDeliveries(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('workflowId') workflowId: string,
  ) {
    return this.repo.workflowDeliveries(q.ownerUserId, workflowId);
  }
  @ApiOkResponse({ standardSchema: z.array(webhookDeliverySchema) })
  @Get(':id/deliveries')
  deliveries(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
  ) {
    return this.repo.deliveries(q.ownerUserId, id);
  }
  @ApiCreatedResponse({ standardSchema: webhookDeliveryReceiptSchema })
  @ApiMethodNotAllowedResponse({
    standardSchema: webhookMethodNotAllowedSchema,
  })
  @Post('deliver')
  deliver(
    @Body({ schema: deliverWebhookSchema }) body: DeliverWebhook,
    @Req() request: FastifyRequest,
  ) {
    const { capability, raw, idempotencyKey, method } = body;
    return this.service.deliver(
      capability,
      raw,
      idempotencyKey,
      request.id,
      method,
    );
  }
}
