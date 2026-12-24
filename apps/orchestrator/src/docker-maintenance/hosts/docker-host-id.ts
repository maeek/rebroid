import {
  Injectable,
  NotFoundException,
  type PipeTransform,
} from '@nestjs/common';
import { LOCAL_ENGINE_HOST } from '@rebroid/engine-adapter/contracts';
import { z } from 'zod';

const hostId = z.union([z.literal(LOCAL_ENGINE_HOST), z.uuid()]);

/** Reads the host of a route: `local` for Rebroid's own, else a UUID. */
@Injectable()
export class DockerHostIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    const id = hostId.safeParse(value);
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
