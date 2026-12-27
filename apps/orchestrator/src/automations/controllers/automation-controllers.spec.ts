import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { zodToOpenApi } from '../../common/zod-to-openapi';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import type { FeatureFlagKey } from '../../feature-flags/feature-flag.registry';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import { AutomationAiYamlDraftService } from '../ai/automation-ai-yaml-draft.service';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { AdHocAiAutomationsService } from '../services/ad-hoc-ai-automations.service';
import { AdHocStepRunsService } from '../services/ad-hoc-step-runs.service';
import { AutomationRunDetailsService } from '../services/automation-run-details.service';
import { AutomationRunHistoryService } from '../services/automation-run-history.service';
import { AutomationRunRequestsService } from '../services/automation-run-requests.service';
import { AutomationTriggersService } from '../services/automation-triggers.service';
import { AutomationsQueryService } from '../services/automations-query.service';
import { AutomationsService } from '../services/automations.service';
import { automationControllers } from './automation-controllers';

const committedContract = () =>
  JSON.parse(
    readFileSync(resolve(__dirname, '../../../openapi.json'), 'utf8'),
  ) as OpenAPIObject;

const fixture = async () => {
  const disabled = new Set<FeatureFlagKey>();
  const services = {
    registry: { listCommands: jest.fn().mockReturnValue([]) },
    definitions: { validateYaml: jest.fn().mockReturnValue({ valid: true }) },
    yamlDrafts: {
      async *draftEvents() {
        yield {
          type: 'draft.failed',
          message: 'Fixture outcome',
          data: { status: 400 },
        };
      },
    },
    adHocAi: { listAdHocAiRunHistory: jest.fn().mockResolvedValue([]) },
    stepRuns: { run: jest.fn().mockResolvedValue({ id: 'run' }) },
    queries: {
      listGrid: jest.fn().mockResolvedValue({ items: [] }),
      get: jest.fn().mockResolvedValue({ id: 'workflow' }),
    },
    details: { getRun: jest.fn().mockResolvedValue({ id: 'run' }) },
    triggers: { list: jest.fn().mockResolvedValue([]) },
  };
  const module = await Test.createTestingModule({
    controllers: automationControllers,
    providers: [
      {
        provide: AutomationCommandRegistryService,
        useValue: services.registry,
      },
      { provide: AutomationDefinitionService, useValue: services.definitions },
      { provide: AutomationAiYamlDraftService, useValue: services.yamlDrafts },
      { provide: AdHocAiAutomationsService, useValue: services.adHocAi },
      { provide: AdHocStepRunsService, useValue: services.stepRuns },
      { provide: AutomationsQueryService, useValue: services.queries },
      { provide: AutomationsService, useValue: {} },
      { provide: AutomationRunDetailsService, useValue: services.details },
      { provide: AutomationRunHistoryService, useValue: {} },
      { provide: AutomationRunRequestsService, useValue: {} },
      { provide: AutomationTriggersService, useValue: services.triggers },
      {
        provide: FeatureFlagsService,
        useValue: {
          assertEnabled: (key: FeatureFlagKey) => {
            if (disabled.has(key)) throw new FeatureDisabledException(key);
          },
        },
      },
    ],
  }).compile();
  const app = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
  );
  app.setGlobalPrefix('api/v1');
  app.useGlobalGuards(
    new FeatureFlagsGuard(new Reflector(), module.get(FeatureFlagsService)),
  );
  await app.init();
  return { app, disabled, services };
};

it('publishes the committed automation contract in its committed order', async () => {
  const { app } = await fixture();
  try {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
      { standardSchemaConverter: zodToOpenApi },
    );
    const committed = committedContract();
    const automationPaths = (paths: OpenAPIObject['paths']) =>
      Object.keys(paths).filter((path) =>
        path.startsWith('/api/v1/automations'),
      );
    expect(Object.keys(doc.paths)).toEqual(automationPaths(committed.paths));
    for (const path of Object.keys(doc.paths)) {
      expect(JSON.stringify(doc.paths[path])).toBe(
        JSON.stringify(committed.paths[path]),
      );
    }
    for (const [name, schema] of Object.entries(
      doc.components?.schemas ?? {},
    )) {
      expect([name, schema]).toEqual([
        name,
        committed.components?.schemas?.[name],
      ]);
    }
  } finally {
    await app.close();
  }
});

it.each([
  {
    controller: 'authoring',
    url: '/automations/validate-yaml',
    method: 'POST' as const,
    payload: { yaml: 'name: fixture' },
    feature: 'feature.workflows' as const,
    call: 'definitions.validateYaml',
  },
  {
    controller: 'ad-hoc AI',
    url: '/automations/ai/run-history?ownerUserId=owner&targetDeviceId=phone&limit=2',
    feature: 'feature.ai' as const,
    call: 'adHocAi.listAdHocAiRunHistory',
  },
  {
    controller: 'step trial',
    url: '/automations/steps/runs',
    method: 'POST' as const,
    payload: {
      ownerUserId: 'owner',
      targetDeviceId: 'phone',
      uses: 'screen.tap',
      with: { x: 0.05, y: 0.05 },
    },
    feature: 'feature.workflows' as const,
    call: 'stepRuns.run',
  },
  {
    controller: 'definitions',
    url: '/automations/grid?ownerUserId=owner',
    feature: 'feature.workflows' as const,
    call: 'queries.listGrid',
  },
  {
    controller: 'triggers',
    url: '/automations/triggers?ownerUserId=owner',
    feature: 'feature.workflows' as const,
    call: 'triggers.list',
  },
  {
    controller: 'workflow',
    url: '/automations/workflow?ownerUserId=owner',
    feature: 'feature.workflows' as const,
    call: 'queries.get',
  },
])(
  'routes and guards the $controller controller',
  async ({ url, method, payload, feature, call }) => {
    const { app, disabled, services } = await fixture();
    try {
      const request = { method: method ?? ('GET' as const), url, payload };
      const [service, name] = call.split('.') as [
        keyof typeof services,
        string,
      ];
      const handler = (services[service] as Record<string, jest.Mock>)[name];
      disabled.add(feature);
      const blocked = await app.inject({
        ...request,
        url: `/api/v1${url}`,
      });
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json()).toMatchObject({ code: 'feature_disabled' });
      expect(handler).not.toHaveBeenCalled();
      disabled.clear();
      const allowed = await app.inject({ ...request, url: `/api/v1${url}` });
      expect(allowed.statusCode).toBeLessThan(300);
      expect(handler).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  },
);

it('routes run reads without a feature gate and keeps static run paths ahead of workflow ids', async () => {
  const { app, disabled, services } = await fixture();
  try {
    disabled.add('feature.workflows');
    const response = await app.inject({
      url: '/api/v1/automations/runs/run-1?ownerUserId=owner',
    });
    expect(response.statusCode).toBe(200);
    expect(services.details.getRun).toHaveBeenCalledWith('owner', 'run-1');
    expect(services.queries.get).not.toHaveBeenCalled();
    expect(
      (await app.inject({ url: '/api/v1/automations/commands' })).statusCode,
    ).toBe(200);
  } finally {
    await app.close();
  }
});

it('streams YAML drafts as server-sent events', async () => {
  const { app } = await fixture();
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/automations/draft-yaml/stream',
      payload: { prompt: 'Draft a workflow' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/event-stream/);
    expect(response.body).toContain('event: draft.failed');
    expect(response.body).toContain('Fixture outcome');
  } finally {
    await app.close();
  }
});
