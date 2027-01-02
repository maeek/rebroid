import {
  Injectable,
  NotFoundException,
  type PipeTransform,
} from '@nestjs/common';
import { LOCAL_ENGINE_HOST } from '@rebroid/engine-adapter/contracts';
import { z } from 'zod';

/** `local` for Rebroid's own host, else the UUID of an agent's. */
export const dockerHostId = z.union([z.literal(LOCAL_ENGINE_HOST), z.uuid()]);

/** Reads the host of a route: `local` for Rebroid's own, else a UUID. */
@Injectable()
export class DockerHostIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    const id = dockerHostId.safeParse(value);
    if (!id.success)
      throw new NotFoundException('There is no Docker host with this id.');
    return id.data;
  }
}

export const isLocalHost = (id: string) => id === LOCAL_ENGINE_HOST;
