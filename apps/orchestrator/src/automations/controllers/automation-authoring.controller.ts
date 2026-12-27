import {
  automationCommandSchema,
  automationValidationSchema,
  draftAutomationYamlSchema,
  validateAutomationYamlSchema,
  type AutomationCommand,
  type DraftAutomationYaml,
  type ValidateAutomationYaml,
} from '@rebroid/core/contracts/automations';
import { z } from 'zod';
import { once } from 'node:events';
import { Body, Controller, Get, Post, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { AutomationAiYamlDraftService } from '../ai/automation-ai-yaml-draft.service';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { automationsOperation } from './automations-operation';

/** Workflow authoring aids: the command catalog, YAML validation and AI drafting. */
@ApiTags('automations')
@Controller('automations')
export class AutomationAuthoringController {
  constructor(
    private readonly registry: AutomationCommandRegistryService,
    private readonly definitions: AutomationDefinitionService,
    private readonly yamlDrafts: AutomationAiYamlDraftService,
  ) {}

  @Get('commands')
  @ApiOperation(automationsOperation('listCommands'))
  @ApiOkResponse({ standardSchema: z.array(automationCommandSchema) })
  listCommands(): AutomationCommand[] {
    return this.registry.listCommands();
  }

  @RequiresFeature('feature.workflows')
  @Post('validate-yaml')
  @ApiOperation(automationsOperation('validateYaml'))
  @ApiOkResponse({ standardSchema: automationValidationSchema })
  validateYaml(
    @Body({ schema: validateAutomationYamlSchema }) dto: ValidateAutomationYaml,
  ) {
    return this.definitions.validateYaml(dto.yaml);
  }

  @RequiresFeature('feature.ai', 'feature.workflows')
  @Post('draft-yaml/stream')
  @ApiOperation(automationsOperation('draftYamlStream'))
  @ApiOkResponse({
    description: 'Server-sent draft generation events.',
  })
  async draftYamlStream(
    @Body({ schema: draftAutomationYamlSchema }) dto: DraftAutomationYaml,
    @Res() reply: FastifyReply,
  ) {
    const abortController = new AbortController();
    const close = () => abortController.abort();
    reply.raw.once('close', close);
    const requestId = reply.getHeader('x-request-id');
    reply.hijack();
    reply.raw.writeHead(200, {
      ...(typeof requestId === 'string' ? { 'x-request-id': requestId } : {}),
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
    });
    try {
      for await (const event of this.yamlDrafts.draftEvents(dto, {
        abortSignal: abortController.signal,
      })) {
        if (reply.raw.destroyed) break;
        if (!reply.raw.write(sseEvent(event.type, event))) {
          await once(reply.raw, 'drain', { signal: abortController.signal });
        }
      }
      if (!reply.raw.destroyed) reply.raw.end();
    } catch (error) {
      if (!abortController.signal.aborted)
        reply.raw.destroy(error instanceof Error ? error : undefined);
    } finally {
      reply.raw.off('close', close);
      close();
    }
  }
}

const sseEvent = (eventName: string, payload: unknown) =>
  `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
