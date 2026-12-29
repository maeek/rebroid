import type { DockerImageUpdateState } from '@rebroid/core/contracts/docker';
import {
  isPinnedReference,
  type PlatformContainer,
  type PlatformImage,
} from '@rebroid/engine-adapter/contracts';
import { normalizeImageReference } from '../images/utils/image-reference-match';

/** What is compared of an image. */
export type NamedImage = Pick<PlatformImage, 'id' | 'repoTags' | 'repoDigests'>;

/** A name to ask a registry about, and the image to compare with its answer. */
export interface RegistryQuestion {
  reference: string;
  image: NamedImage;
  /** Whether the host has the image under the name, or no image any more. */
  isNamed: boolean;
}

/** What is known about one name on one host. */
export interface RegistryRecord {
  /** The last good answer, which a failed read does not replace. */
  answer: {
    /** Of the newest image under the name. */
    digests: readonly string[];
    /** The image that the host had for the name then, or null for none. */
    imageId: string | null;
    at: number;
  } | null;
  /** When the last read failed, or null when it did not. */
  failedAt: number | null;
}

export type RecordOf = (reference: string) => RegistryRecord | undefined;

type ContainerUpdateState = 'available' | 'current' | null;
/** A container whose image lost its name to a newer one, which nobody has to be asked about. */
type ContainerQuestion = RegistryQuestion | 'replaced' | null;

export const digestOf = (repoDigest: string) =>
  repoDigest.slice(repoDigest.lastIndexOf('@') + 1);

const repositoryOf = (reference: string) =>
  normalizeImageReference(reference).replace(/(?:@.*|:[^:/]*)$/, '');

/** Podman puts it before the names of images that were built on the host. */
const builtHere = 'localhost/';

/**
 * Whether the image was pulled under this name. One that was built or only
 * tagged on the host has no digest there, and a registry may know another
 * image by its name. Docker's containerd store gives every image a digest, so
 * there the registry has to say that it does not know the name.
 */
const cameFromRegistry = (
  { repoDigests }: NamedImage,
  reference: string,
): boolean => {
  if (reference.startsWith(builtHere)) return false;
  const repository = repositoryOf(reference);
  return repoDigests.some((digest) => repositoryOf(digest) === repository);
};

const isoOrNull = (at: number | null) =>
  at === null ? null : new Date(at).toISOString();

/** Some engines write the kind of the digest before an id only in some places. */
export const bareId = (id: string) => id.replace(/^sha256:/, '');

export const namedIdOf = ({ image, isNamed }: RegistryQuestion) =>
  isNamed ? bareId(image.id) : null;

/** The images of one host by their ids and names. */
export class HostImages {
  private readonly byId = new Map<string, NamedImage>();
  private readonly byName = new Map<string, NamedImage>();

  constructor(images: readonly NamedImage[]) {
    for (const image of images) {
      this.byId.set(bareId(image.id), image);
      for (const tag of image.repoTags)
        this.byName.set(normalizeImageReference(tag), image);
    }
  }

  /** What a registry has to be asked before a container is updated, or null when it cannot be. */
  updateQuestionOf(
    container: Pick<PlatformContainer, 'image' | 'imageId'>,
    reference: string,
  ): RegistryQuestion | null {
    const question = this.questionOf(container, reference);
    if (question !== 'replaced') return question;
    const image = this.byName.get(normalizeImageReference(reference));
    return image ? { reference, image, isNamed: true } : null;
  }

  /** Whether an image is one of those that a registry named. */
  isOneOf(imageId: string, digests: readonly string[]): boolean {
    const image = this.byId.get(bareId(imageId));
    return !!image?.repoDigests.some((one) => digests.includes(digestOf(one)));
  }

  /** Whether the name of a container stands for an image that no registry gave. */
  private isLocal(
    { imageId }: Pick<PlatformContainer, 'imageId'>,
    reference: string,
  ): boolean {
    const image =
      this.byName.get(normalizeImageReference(reference)) ??
      this.byId.get(bareId(imageId));
    return image !== undefined && !cameFromRegistry(image, reference);
  }

  /** What a list shows about the image of a container. */
  stateOf(
    container: Pick<PlatformContainer, 'image' | 'imageId'>,
    reference: string,
    recordOf: RecordOf,
  ): DockerImageUpdateState {
    if (this.isLocal(container, reference))
      return { update: 'local', updateReference: null, updateCheckedAt: null };
    const question = this.questionOf(container, reference);
    if (question === 'replaced')
      return {
        update: 'available',
        updateReference: reference,
        updateCheckedAt: null,
      };
    const known = question && stateOf(question, recordOf(reference));
    return {
      update: known?.update ?? null,
      updateReference: reference,
      updateCheckedAt: isoOrNull(known?.at ?? null),
    };
  }

  /** What has to be known to tell whether a container runs the newest image of its name. */
  questionOf(
    { image: shown, imageId }: Pick<PlatformContainer, 'image' | 'imageId'>,
    reference: string,
  ): ContainerQuestion {
    const own = this.byId.get(bareId(imageId));
    const named = this.byName.get(normalizeImageReference(reference));
    const image = named ?? own;
    if (!image || !cameFromRegistry(image, reference)) return null;
    if (bareId(image.id) === bareId(imageId))
      return { reference, image, isNamed: named !== undefined };
    // An image that is not in the list proves nothing, unless the engine shows its id for its lost name.
    return own || isPinnedReference(shown) ? 'replaced' : null;
  }
}

/** The names of an image that a registry can be asked about. */
export const questionsOf = (image: NamedImage): RegistryQuestion[] =>
  image.repoTags
    .filter((tag) => cameFromRegistry(image, tag))
    .map((reference) => ({ reference, image, isNamed: true }));

const stateOf = (
  question: RegistryQuestion,
  { answer, failedAt }: RegistryRecord = { answer: null, failedAt: null },
): { update: 'available' | 'current' | 'failed' | null; at: number | null } => {
  if (answer) {
    const { digests, imageId, at } = answer;
    const { repoDigests } = question.image;
    if (repoDigests.some((digest) => digests.includes(digestOf(digest))))
      return { update: 'current', at };
    // Else the name has moved to this image since, and the registry may have no newer one.
    if (!question.isNamed || imageId === namedIdOf(question))
      return { update: 'available', at };
  }
  if (failedAt !== null) return { update: 'failed', at: failedAt };
  return { update: null, at: null };
};

export const containerUpdateOf = (
  question: ContainerQuestion,
  recordOf: RecordOf,
): ContainerUpdateState => {
  if (question === 'replaced') return 'available';
  if (!question) return null;
  const { update } = stateOf(question, recordOf(question.reference));
  return update === 'failed' ? null : update;
};

/** With several names, the one that needs a pull or a look speaks for the image. */
const mostPressingFirst = ['available', 'failed', null, 'current'] as const;

export const imageUpdateOf = (
  image: NamedImage,
  recordOf: RecordOf,
): DockerImageUpdateState => {
  const states = questionsOf(image).map((question) => ({
    reference: question.reference,
    ...stateOf(question, recordOf(question.reference)),
  }));
  for (const update of mostPressingFirst) {
    const state = states.find((one) => one.update === update);
    if (state)
      return {
        update,
        updateReference: state.reference,
        updateCheckedAt: isoOrNull(state.at),
      };
  }
  return {
    update: image.repoTags.length > 0 ? 'local' : null,
    updateReference: null,
    updateCheckedAt: null,
  };
};
