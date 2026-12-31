import { Body, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import {
  type MachineTemplate,
  type MachineTemplateList,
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

  /**
   * The templates the caller can use: every template for the `all` scope,
   * enabled ones otherwise. Only the `all` scope gets recipes.
   */
  @Get()
  list(@CallerParam() caller: Caller): MachineTemplateList {
    return { templates: this.templates.list(caller).map(templateDto) };
  }

  @Get(':id')
  get(@CallerParam() caller: Caller, @Param('id') id: string): MachineTemplate {
    return templateDto(this.templates.get(caller, id));
  }

  /**
   * Adds a template. Forbidden outside the `all` scope; 400 for a recipe a
   * template cannot keep.
   */
  @Post()
  @HttpCode(201)
  async create(
    @CallerParam() caller: Caller,
    @Body({ schema: saveMachineTemplateSchema }) dto: SaveMachineTemplate,
  ): Promise<MachineTemplate> {
    return templateDto(await this.templates.create(caller, dto));
  }

  /**
   * Replaces a template. Machines already made from it keep their hardware.
   * Forbidden outside the `all` scope.
   */
  @Put(':id')
  async update(
    @CallerParam() caller: Caller,
    @Param('id') id: string,
    @Body({ schema: saveMachineTemplateSchema }) dto: SaveMachineTemplate,
  ): Promise<MachineTemplate> {
    return templateDto(await this.templates.update(caller, id, dto));
  }

  /**
   * Deletes a template. Machines made from it stay. Forbidden outside the `all`
   * scope.
   */
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CallerParam() caller: Caller,
    @Param('id') id: string,
  ): Promise<void> {
    await this.templates.remove(caller, id);
  }
}
