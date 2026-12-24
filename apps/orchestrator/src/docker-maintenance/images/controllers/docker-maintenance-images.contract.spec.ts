import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { zodToOpenApi } from '../../../common/zod-to-openapi';
import { DOCKER_PLATFORM_IMAGES } from '../../../docker/contracts/docker-platform-images.port';
import { RemoteDockerCommandService } from '../../hosts/remote-docker-command.service';
import { RemoteDockerQueryService } from '../../hosts/remote-docker-query.service';
import { DockerMaintenanceImageQueryService } from '../services/docker-maintenance-image-query.service';
import { DockerMaintenanceImagesController } from './docker-maintenance-images.controller';

it('matches the committed OpenAPI contract for platform images', async () => {
  const module = await Test.createTestingModule({
    controllers: [DockerMaintenanceImagesController],
    providers: [
      { provide: DOCKER_PLATFORM_IMAGES, useValue: {} },
      { provide: DockerMaintenanceImageQueryService, useValue: {} },
      { provide: RemoteDockerQueryService, useValue: {} },
      { provide: RemoteDockerCommandService, useValue: {} },
    ],
  }).compile();
  const app = module.createNestApplication(new FastifyAdapter());
  try {
    app.setGlobalPrefix('api/v1');
    const generated = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
      { standardSchemaConverter: zodToOpenApi },
    );
    const committed = JSON.parse(
      readFileSync(
        resolve(
          __dirname,
          '../../../../../../packages/orchestrator-contracts/openapi.json',
        ),
        'utf8',
      ),
    ) as typeof generated;
    const paths = Object.keys(generated.paths);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths)
      expect(committed.paths[path]).toEqual(generated.paths[path]);
    for (const [name, schema] of Object.entries(
      generated.components?.schemas ?? {},
    ))
      expect(committed.components?.schemas?.[name]).toEqual(schema);
  } finally {
    await app.close();
  }
});
