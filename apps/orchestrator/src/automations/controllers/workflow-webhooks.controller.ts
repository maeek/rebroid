import type { RequestSource } from '@rebroid/core/access/headers';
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
  createWebhookListenerSchema,
  createWebhookSchema,
  deliverWebhookSchema,
  enableWebhookSchema,
  renameWebhookSchema,
  updateWebhookListenerSchema,
  updateWebhookSettingsSchema,
  type CreateWebhook,
  type CreateWebhookListener,
  type DeliverWebhook,
  type EnableWebhook,
  type RenameWebhook,
  type UpdateWebhookListener,
  type UpdateWebhookSettings,
} from '@rebroid/core/contracts/workflow-webhooks';
import type { FastifyRequest } from 'fastify';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { AskedBy } from '../../common/request-source.decorator';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { WorkflowWebhooksRepository } from '../persistence/workflow-webhooks.repository';
import { WorkflowWebhooksService } from '../webhooks/workflow-webhooks.service';

@Controller('workflow-webhooks')
export class WorkflowWebhooksController {
  constructor(
    private readonly repo: WorkflowWebhooksRepository,
    private readonly service: WorkflowWebhooksService,
    private readonly features: FeatureFlagsService,
  ) {}
  @Get()
  list(@Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery) {
    return this.repo.list(q.ownerUserId);
  }
  @Get('summaries')
  listSummaries(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
  ) {
    return this.repo.listSummaries(q.ownerUserId);
  }
  @Get(':id')
  get(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
  ) {
    return this.repo.get(q.ownerUserId, id);
  }
  @Post()
  @RequiresFeature('feature.workflows')
  create(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Body({ schema: createWebhookSchema }) body: CreateWebhook,
  ) {
    const { name, ...settings } = body;
    return this.repo.create(q.ownerUserId, name, settings);
  }
  @HttpCode(200)
  @Post(':id/copy-url')
  @RequiresFeature('feature.workflows')
  copyUrl(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
  ) {
    return this.repo.copyUrl(q.ownerUserId, id);
  }
  @Patch(':id/name')
  @RequiresFeature('feature.workflows')
  rename(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
    @Body({ schema: renameWebhookSchema }) body: RenameWebhook,
  ) {
    return this.repo.rename(q.ownerUserId, id, body.name);
  }
  @Patch(':id/settings')
  @RequiresFeature('feature.workflows')
  updateSettings(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
    @Body({ schema: updateWebhookSettingsSchema }) body: UpdateWebhookSettings,
  ) {
    return this.repo.updateSettings(q.ownerUserId, id, body);
  }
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
  @Delete(':id')
  remove(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
  ) {
    return this.repo.remove(q.ownerUserId, id);
  }
  @Post(':id/rotate')
  @RequiresFeature('feature.workflows')
  rotate(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
  ) {
    return this.repo.rotate(q.ownerUserId, id);
  }
  @Post(':id/listeners')
  addListener(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
    @Body({ schema: createWebhookListenerSchema }) body: CreateWebhookListener,
    @AskedBy() askedBy: RequestSource,
  ) {
    return this.service.addListener(q.ownerUserId, id, body, askedBy);
  }
  @Patch(':id/listeners/:listenerId')
  updateListener(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
    @Param('listenerId') listenerId: string,
    @Body({ schema: updateWebhookListenerSchema }) body: UpdateWebhookListener,
    @AskedBy() askedBy: RequestSource,
  ) {
    return this.service.updateListener(
      q.ownerUserId,
      id,
      listenerId,
      body,
      askedBy,
    );
  }
  @Delete(':id/listeners/:listenerId')
  removeListener(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
    @Param('listenerId') listenerId: string,
  ) {
    return this.repo.removeListener(q.ownerUserId, id, listenerId);
  }
  @Get('workflows/:workflowId/deliveries')
  workflowDeliveries(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('workflowId') workflowId: string,
  ) {
    return this.repo.workflowDeliveries(q.ownerUserId, workflowId);
  }
  @Get(':id/deliveries')
  deliveries(
    @Query({ schema: automationOwnerQuerySchema }) q: AutomationOwnerQuery,
    @Param('id') id: string,
  ) {
    return this.repo.deliveries(q.ownerUserId, id);
  }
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
