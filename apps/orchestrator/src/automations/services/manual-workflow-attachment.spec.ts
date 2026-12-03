import { Test } from '@nestjs/testing';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { AutomationsQueryService } from './automations-query.service';
import { AutomationsService } from './automations.service';

it('binds a manual external run to the verified attachment at queue admission', async () => {
  const enqueue = jest.fn().mockResolvedValue({});
  const module = await Test.createTestingModule({
    providers: [
      AutomationsService,
      { provide: AutomationRunnerService, useValue: { enqueue } },
      { provide: AutomationsDtoMapper, useValue: { run: () => ({}) } },
      {
        provide: AutomationsQueryService,
        useValue: { getEntity: () => ({ id: 'workflow' }) },
      },
      {
        provide: AutomationTargetApplicationService,
        useValue: {
          assertOwnerAccess: () => ({
            kind: 'external',
            attachmentId: 'current',
          }),
        },
      },
    ],
  })
    .useMocker(() => ({}))
    .compile();
  try {
    const service = module.get(AutomationsService);
    const run = (attachmentId?: string) =>
      service.run('owner', 'workflow', {
        ownerUserId: 'owner',
        targetDeviceId: 'phone',
        attachmentId,
      });
    for (const id of [undefined, 'old'])
      await expect(run(id)).rejects.toThrow('verified device attachment');
    expect(enqueue).not.toHaveBeenCalled();
    await run('current');
    expect(enqueue).toHaveBeenCalledWith(
      { id: 'workflow' },
      expect.anything(),
      expect.objectContaining({ targetAttachmentId: 'current' }),
    );
  } finally {
    await module.close();
  }
});
