import { Body, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
} from '@nestjs/swagger';
import {
  type MachineTemplate,
  type MachineTemplateList,
  machineTemplateListSchema,
  machineTemplateSchema,
  type SaveMachineTemplate,
  saveMachineTemplateSchema,
} from '@rebroid/core/virtual-machines/provisioning';
import {
  MachineTemplatesService,
  type TemplateView,
} from '../provisioning/machine-templates.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

const templateDto = (view: TemplateView): MachineTemplate => ({
  ...view,
  createdAt: view.createdAt.toISOString(),
  updatedAt: view.updatedAt.toISOString(),
});

/** Machine templates: administrators keep them; anyone who may create machines lists the enabled ones. */
@VirtualMachinesController('virtual-machines/templates')
export class MachineTemplatesController {
  constructor(private readonly templates: MachineTemplatesService) {}

  @Get()
  @ApiOperation({
    summary:
      'The templates the caller can use: every template for the `all` scope, enabled ones otherwise. Only the `all` scope gets recipes.',
  })
  @ApiOkResponse({ standardSchema: machineTemplateListSchema })
  list(@CallerParam() caller: Caller): MachineTemplateList {
    return { templates: this.templates.list(caller).map(templateDto) };
  }

  @Get(':id')
  @ApiOperation({ summary: 'One template the caller can use.' })
  @ApiOkResponse({ standardSchema: machineTemplateSchema })
  get(@CallerParam() caller: Caller, @Param('id') id: string): MachineTemplate {
    return templateDto(this.templates.get(caller, id));
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Adds a template. Forbidden outside the `all` scope; 400 for a recipe a template cannot keep.',
  })
  @ApiCreatedResponse({ standardSchema: machineTemplateSchema })
  async create(
    @CallerParam() caller: Caller,
    @Body({ schema: saveMachineTemplateSchema }) dto: SaveMachineTemplate,
  ): Promise<MachineTemplate> {
    return templateDto(await this.templates.create(caller, dto));
  }

  @Put(':id')
  @ApiOperation({
    summary:
      'Replaces a template. Machines already made from it keep their hardware. Forbidden outside the `all` scope.',
  })
  @ApiOkResponse({ standardSchema: machineTemplateSchema })
  async update(
    @CallerParam() caller: Caller,
    @Param('id') id: string,
    @Body({ schema: saveMachineTemplateSchema }) dto: SaveMachineTemplate,
  ): Promise<MachineTemplate> {
    return templateDto(await this.templates.update(caller, id, dto));
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Deletes a template. Machines made from it stay. Forbidden outside the `all` scope.',
  })
  @ApiNoContentResponse()
  async remove(
    @CallerParam() caller: Caller,
    @Param('id') id: string,
  ): Promise<void> {
    await this.templates.remove(caller, id);
  }
}
