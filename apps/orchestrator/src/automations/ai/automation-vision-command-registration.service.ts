import { Injectable, OnModuleInit } from '@nestjs/common';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { ScreenTextAutomationCommandsService } from '../commands/screen-text-automation-commands.service';
import { VisionAutomationCommandsService } from '../commands/vision-automation-commands.service';

@Injectable()
export class AutomationVisionCommandRegistrationService implements OnModuleInit {
  constructor(
    private readonly registry: AutomationCommandRegistryService,
    private readonly commands: VisionAutomationCommandsService,
    private readonly screenText: ScreenTextAutomationCommandsService,
  ) {}

  onModuleInit() {
    this.registry.register(this.commands.list());
    this.registry.register(this.screenText.list());
  }
}
