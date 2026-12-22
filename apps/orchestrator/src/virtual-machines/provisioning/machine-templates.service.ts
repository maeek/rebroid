import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import type { BlueprintVolumeRef } from '@rebroid/libvirt-adapter/contracts';
import { MachineMetadataStore } from '../metadata/machine-metadata.store';
import { MachineTemplate } from '../persistence/machine-template.entity';
import { MachineTemplateRepository } from '../persistence/machine-template.repository';
import { errorBody } from '../../common/errors/error-body';
import type { Caller } from '../scope/caller';
import { parseRecipe, RecipeError, type MachineRecipe } from './machine-recipe';

const templateLimits = {
  nameLength: 80,
  descriptionLength: 500,
  maxPerUser: 1000,
} as const;

export interface TemplateInput {
  name: unknown;
  description?: unknown;
  hostId: unknown;
  recipe: unknown;
  maxPerUser?: unknown;
  enabled: unknown;
}

/** A template as callers see it. Only administrators get its recipe; everyone gets what it makes. */
export interface TemplateView {
  id: string;
  name: string;
  description: string;
  hostId: string;
  enabled: boolean;
  maxPerUser: number | null;
  /** How many machines from it the caller owns now. */
  ownedByCaller: number;
  summary: {
    osPreset: MachineRecipe['osPreset'];
    vcpus: number;
    memoryMib: number;
    diskBytes: number | null;
    diskSource: 'new' | 'clone' | 'existing' | null;
    firmware: MachineRecipe['firmware'];
    hasInstallImage: boolean;
  };
  recipe: MachineRecipe | null;
  createdAt: Date;
  updatedAt: Date;
}

const invalid = (field: string, message: string) =>
  new BadRequestException(
    errorBody('invalid_template', message, { fields: [field] }),
  );

const text = (
  value: unknown,
  field: string,
  max: number,
  required: boolean,
) => {
  if (value === undefined || value === null) {
    if (required) throw invalid(field, 'This field is required.');
    return '';
  }
  if (typeof value !== 'string') throw invalid(field, 'Expected text.');
  const trimmed = value.trim();
  if (required && trimmed.length === 0)
    throw invalid(field, 'This field is required.');
  if (trimmed.length > max)
    throw invalid(field, `Use at most ${max} characters.`);
  return trimmed;
};

const limit = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > templateLimits.maxPerUser
  ) {
    throw invalid(
      'maxPerUser',
      `Expected a whole number from 1 to ${templateLimits.maxPerUser}.`,
    );
  }
  return value;
};

const recipeOf = (value: unknown): MachineRecipe => {
  try {
    return parseRecipe(value, { forTemplate: true });
  } catch (error) {
    if (error instanceof RecipeError)
      throw invalid(`recipe.${error.field}`, error.message);
    throw error;
  }
};

/** The volumes a template's machines are made from: its installation image and the disk it clones. */
const volumesOf = (template: MachineTemplate): BlueprintVolumeRef[] => {
  // Read as stored: a recipe this release no longer accepts still names them.
  const { cdrom, disk } = JSON.parse(template.recipe) as MachineRecipe;
  return [cdrom, disk?.kind === 'clone' ? disk.from : null].filter(
    (volume) => volume != null,
  );
};

/**
 * The templates administrators keep for new machines. Everyone who may
 * create machines sees the enabled ones; only administrators see disabled
 * ones, the recipes, and change them. A machine made from a template keeps
 * its id in its record, which is how `maxPerUser` is counted; deleting a
 * template leaves those machines as they are.
 */
@Injectable()
export class MachineTemplatesService implements OnModuleInit {
  private templates = new Map<string, MachineTemplate>();

  constructor(
    private readonly repository: MachineTemplateRepository,
    private readonly store: MachineMetadataStore,
  ) {}

  async onModuleInit() {
    for (const template of await this.repository.list()) {
      this.templates.set(template.id, template);
    }
  }

  list(caller: Caller): TemplateView[] {
    return [...this.templates.values()]
      .filter((template) => caller.scope === 'all' || template.enabled)
      .sort((a, b) => a.name.localeCompare(b.name))
      .flatMap((template) => {
        const view = this.viewOf(caller, template);
        return view ? [view] : [];
      });
  }

  get(caller: Caller, id: string): TemplateView {
    const view = this.viewOf(caller, this.usable(caller, id));
    if (!view)
      throw new NotFoundException(
        errorBody('not_found', 'Template not found.'),
      );
    return view;
  }

  /** A template the caller may create machines from: any for administrators, enabled ones for everyone else. */
  usable(caller: Caller, id: string): MachineTemplate {
    const template = this.templates.get(id);
    if (!template || (caller.scope !== 'all' && !template.enabled)) {
      throw new NotFoundException(
        errorBody('not_found', 'Template not found.'),
      );
    }
    return template;
  }

  /** The machines from a template that a person owns now. */
  countOwned(templateId: string, userId: string): number {
    return this.store
      .all()
      .filter(
        (record) =>
          record.templateId === templateId &&
          record.ownerUserId === userId &&
          !record.hostRemovedAt,
      ).length;
  }

  /** Whether a template of the host, enabled or not, makes machines from the volume. */
  usesVolume(hostId: string, volume: BlueprintVolumeRef): boolean {
    return [...this.templates.values()].some(
      (template) =>
        template.hostId === hostId &&
        volumesOf(template).some(
          (used) =>
            used.volume === volume.volume &&
            used.poolUuid.toLowerCase() === volume.poolUuid.toLowerCase(),
        ),
    );
  }

  async create(caller: Caller, input: TemplateInput): Promise<TemplateView> {
    this.assertAll(caller);
    const now = new Date();
    const template = await this.repository.save({
      id: randomUUID(),
      ...this.fieldsOf(input),
      createdAt: now,
      updatedAt: now,
    });
    this.templates.set(template.id, template);
    return this.viewOf(caller, template)!;
  }

  async update(
    caller: Caller,
    id: string,
    input: TemplateInput,
  ): Promise<TemplateView> {
    this.assertAll(caller);
    const current = this.templates.get(id);
    if (!current)
      throw new NotFoundException(
        errorBody('not_found', 'Template not found.'),
      );
    const template = await this.repository.save({
      ...current,
      ...this.fieldsOf(input),
      updatedAt: new Date(),
    });
    this.templates.set(template.id, template);
    return this.viewOf(caller, template)!;
  }

  async remove(caller: Caller, id: string): Promise<void> {
    this.assertAll(caller);
    if (!(await this.repository.remove(id))) {
      throw new NotFoundException(
        errorBody('not_found', 'Template not found.'),
      );
    }
    this.templates.delete(id);
  }

  private fieldsOf(input: TemplateInput) {
    if (typeof input.enabled !== 'boolean')
      throw invalid('enabled', 'Expected true or false.');
    const hostId = text(input.hostId, 'hostId', 200, true);
    return {
      name: text(input.name, 'name', templateLimits.nameLength, true),
      description: text(
        input.description,
        'description',
        templateLimits.descriptionLength,
        false,
      ),
      hostId,
      recipe: JSON.stringify(recipeOf(input.recipe)),
      maxPerUser: limit(input.maxPerUser),
      enabled: input.enabled,
    };
  }

  /** Null for a stored recipe this release can no longer read: it is left out rather than offered broken. */
  private viewOf(
    caller: Caller,
    template: MachineTemplate,
  ): TemplateView | null {
    let recipe: MachineRecipe;
    try {
      recipe = parseRecipe(JSON.parse(template.recipe) as unknown, {
        forTemplate: true,
      });
    } catch {
      return null;
    }
    const disk = recipe.disk;
    let diskBytes: number | null = null;
    if (disk?.kind === 'new') diskBytes = disk.sizeBytes;
    else if (disk?.kind === 'clone') diskBytes = disk.sizeBytes;
    return {
      id: template.id,
      name: template.name,
      description: template.description,
      hostId: template.hostId,
      enabled: template.enabled,
      maxPerUser: template.maxPerUser,
      ownedByCaller: this.countOwned(template.id, caller.userId),
      summary: {
        osPreset: recipe.osPreset,
        vcpus: recipe.vcpus,
        memoryMib: recipe.memoryMib,
        diskBytes,
        diskSource: disk?.kind ?? null,
        firmware: recipe.firmware,
        hasInstallImage: recipe.cdrom !== null,
      },
      recipe: caller.scope === 'all' ? recipe : null,
      createdAt: template.createdAt,
      updatedAt: template.updatedAt,
    };
  }

  private assertAll(caller: Caller) {
    if (caller.scope !== 'all') {
      throw new ForbiddenException(
        errorBody(
          'scope_forbidden',
          'Only administrators can change templates.',
        ),
      );
    }
  }
}
