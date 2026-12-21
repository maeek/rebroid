import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { FeatureSupport } from '../../feature-flags/contracts/feature-support-probe';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

const LOCAL_SOCKET_NAME = 'libvirt-sock';

/**
 * Virtual machines are always supported: remote hosts are added in the console. The message notes when the
 * local libvirt host is off or its socket is missing.
 */
@Injectable()
export class VirtualMachinesFeatureSupportService
  implements OnModuleInit, OnModuleDestroy
{
  private unregister?: () => void;

  constructor(
    private readonly features: FeatureFlagsService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    this.unregister = this.features.registerSupportProbe({
      features: [VIRTUAL_MACHINES_FEATURE],
      probe: () => this.support(),
    });
  }

  onModuleDestroy() {
    this.unregister?.();
  }

  async support(): Promise<FeatureSupport> {
    if (this.config.get<boolean>('app.libvirt.localHostEnabled') !== true)
      return {
        status: 'available',
        message: 'No local libvirt host. Add remote hosts after setup.',
      };
    const socketDir = this.config.get<string>('app.libvirt.socketDir') ?? '';
    const socketPath = join(socketDir, LOCAL_SOCKET_NAME);
    try {
      if ((await stat(socketPath)).isSocket())
        return { status: 'available', message: 'Local libvirt host found.' };
    } catch {
      // Reported below.
    }
    return {
      status: 'available',
      message: `Local libvirt socket not found at ${socketPath}. Add remote hosts after setup.`,
    };
  }
}
