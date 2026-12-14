import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { EGRESS_GATEWAYS } from '../contracts/egress-gateways.port';
import { EgressGatewaysController } from './egress-gateways.controller';

it('matches the committed OpenAPI contract for egress gateways', async () => {
  const module = await Test.createTestingModule({
    controllers: [EgressGatewaysController],
    providers: [
      { provide: EGRESS_GATEWAYS, useValue: {} },
      { provide: FeatureFlagsService, useValue: {} },
    ],
  }).compile();
  const app = module.createNestApplication(new FastifyAdapter());
  try {
    app.setGlobalPrefix('api/v1');
    const generated = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    const committed = JSON.parse(
      readFileSync(
        resolve(
          __dirname,
          '../../../../../packages/orchestrator-contracts/openapi.json',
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
