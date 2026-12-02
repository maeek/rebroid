import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ANDROID_APPS_AUTOMATION,
  type AndroidAppsAutomationPort,
} from '../../android-apps/contracts/android-apps-automation.port';
import { shortcutRuntimeKey } from '../runner/shortcut-runtime-key';

@Injectable()
export class AutomationTargetApplicationService {
  constructor(
    @Inject(ANDROID_APPS_AUTOMATION)
    private readonly apps: AndroidAppsAutomationPort,
  ) {}

  async assertOwnerAccess(ownerUserId: string, id?: string | null) {
    if (!id) {
      throw new BadRequestException('targetDeviceId is required.');
    }
    const app = await (this.apps.getAutomationDevice?.(id) ??
      this.apps.get(id));
    if (app.ownerUserId !== ownerUserId) {
      throw new NotFoundException(`Device "${id}" was not found.`);
    }
    return app;
  }

  async assertShortcutRuntime(
    ownerUserId: string,
    id: string,
    expectedKey: string,
  ) {
    const app = await this.assertOwnerAccess(ownerUserId, id);
    if (app.kind === 'external')
      throw new NotFoundException('Managed target not found.');
    const target = await this.apps.captureAutomationTarget(
      app,
      AbortSignal.timeout(10_000),
    );
    if (
      target.kind === 'external' ||
      shortcutRuntimeKey(target) !== expectedKey
    )
      throw new ConflictException(
        'The app runtime changed since the shortcut completed.',
      );
  }
}
