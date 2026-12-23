import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { zodToOpenApi } from '../common/zod-to-openapi';
import { FeatureFlagsController } from './feature-flags.controller';
import { FeatureFlagsService } from './feature-flags.service';

const contractPath = resolve(
  __dirname,
  '../../../../packages/orchestrator-contracts/openapi.json',
);

it('matches the committed OpenAPI contract for features', async () => {
  const module = await Test.createTestingModule({
    controllers: [FeatureFlagsController],
    providers: [{ provide: FeatureFlagsService, useValue: {} }],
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
      readFileSync(contractPath, 'utf8'),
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
