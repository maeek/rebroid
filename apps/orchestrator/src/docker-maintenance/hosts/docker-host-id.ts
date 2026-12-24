import {
  Injectable,
  NotFoundException,
  type PipeTransform,
} from '@nestjs/common';
import { LOCAL_ENGINE_HOST } from '@rebroid/engine-adapter/contracts';
import { z } from 'zod';

const hostId = z.union([z.literal(LOCAL_ENGINE_HOST), z.uuid()]);

/** Reads the host of a route. A route without one is about Rebroid's own host. */
@Injectable()
export class DockerHostIdPipe implements PipeTransform<
  string | undefined,
  string
> {
  transform(value: string | undefined): string {
    const id = hostId.safeParse(value ?? LOCAL_ENGINE_HOST);
    if (!id.success)
      throw new NotFoundException('There is no Docker host with this id.');
    return id.data;
  }
}

export const isLocalHost = (id: string) => id === LOCAL_ENGINE_HOST;

/** For a route that no other host has. */
export const requireLocalHost = (id: string) => {
  if (!isLocalHost(id))
    throw new NotFoundException(
      'This is available only for the host Rebroid runs on.',
    );
};
