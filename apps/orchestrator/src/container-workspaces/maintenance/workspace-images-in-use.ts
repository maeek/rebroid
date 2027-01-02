import { Injectable } from '@nestjs/common';
import { digestOf } from '@rebroid/core/container-workspaces/own-image';
import { OfferedImages } from '../catalog/offered-images.service';
import { workspaceImages } from '../catalog/workspace-images';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import type { WorkspaceTemplate } from '../persistence/workspace-template.entity';
import { WorkspaceTemplatesRepository } from '../persistence/workspace-templates.repository';

/** The digest that a reference is or ends with, none when it names a tag. */
const digestsIn = (reference: string) =>
  reference.startsWith('sha256:')
    ? [reference]
    : (digestOf({}, reference) ?? []);

const mayHaveContainer = ({ desiredState, containerId }: ContainerWorkspace) =>
  desiredState === 'running' || containerId !== null;

/** Which images on the engine a start could still use. */
@Injectable()
export class WorkspaceImagesInUse {
  constructor(
    private readonly offered: OfferedImages,
    private readonly templates: WorkspaceTemplatesRepository,
    private readonly workspaces: ContainerWorkspacesRepository,
  ) {}

  /** What a start from this template pulls. Null once its image is no longer offered. */
  referenceOf({ imageId, imageReference }: WorkspaceTemplate): string | null {
    if (imageReference !== null) return imageReference;
    return this.offered.find(imageId ?? '')?.start.reference ?? null;
  }

  /**
   * The digests of the images that this release offers, that a template uses,
   * also while it is turned off, and that a workspace runs. The first are kept
   * for an administrator who loaded them before making a template.
   */
  async digests(): Promise<ReadonlySet<string>> {
    return new Set((await this.references()).flatMap(digestsIn));
  }

  /** The same images, also by the names of those that no digest pins. */
  async all(): Promise<ReadonlySet<string>> {
    const references = await this.references();
    return new Set([...references, ...references.flatMap(digestsIn)]);
  }

  private async references(): Promise<string[]> {
    const [templates, workspaces] = await Promise.all([
      this.templates.list(),
      this.workspaces.list(),
    ]);
    const references = [
      ...workspaceImages.map(({ digest }) => digest),
      ...templates.map((template) => this.referenceOf(template)),
      ...workspaces
        .filter(mayHaveContainer)
        .flatMap(({ imageDigest, imageReference }) => [
          imageDigest,
          imageReference,
        ]),
    ];
    return references.filter((reference) => reference !== null);
  }
}
