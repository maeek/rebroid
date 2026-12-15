import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CreateAutomationTriggerDto,
  UpdateAutomationScheduleTriggerConfigDto,
  UpdateAutomationTriggerDto,
} from './automation-trigger.dto';

it('publishes the persisted trigger description in create, update, and response contracts', () => {
  const committed = JSON.parse(
    readFileSync(
      resolve(
        __dirname,
        '../../../../../packages/orchestrator-contracts/openapi.json',
      ),
      'utf8',
    ),
  );
  for (const name of [
    'AutomationTriggerDto',
    'CreateAutomationTriggerDto',
    'UpdateAutomationTriggerDto',
  ]) {
    expect(
      committed.components.schemas[name].properties.description,
    ).toMatchObject({ type: 'string', nullable: true });
    expect(
      committed.components.schemas[name].properties.triggerType.enum,
    ).toEqual(['schedule']);
  }
  const patch =
    committed.components.schemas[UpdateAutomationScheduleTriggerConfigDto.name];
  expect(patch.required).toBeUndefined();
  expect(patch.properties.startPolicy.default).toBeUndefined();
});

it.each(['webhook', 'event'])(
  'rejects the unsupported %s trigger on create and update',
  (triggerType) => {
    for (const dto of [
      CreateAutomationTriggerDto,
      UpdateAutomationTriggerDto,
    ]) {
      expect(validateSync(plainToInstance(dto, { triggerType }))).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ property: 'triggerType' }),
        ]),
      );
    }
  },
);
