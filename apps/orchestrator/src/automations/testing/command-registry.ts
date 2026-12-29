import { AiAutomationCommandsService } from '../commands/ai-automation-commands.service';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { ContainerNetworkAutomationCommandsService } from '../commands/container-network-automation-commands.service';
import { GenericAutomationCommandsService } from '../commands/generic-automation-commands.service';
import { ScreenTextAutomationCommandsService } from '../commands/screen-text-automation-commands.service';
import { VisionAutomationCommandsService } from '../commands/vision-automation-commands.service';

/** The real registry with every command. */
export const commandRegistry = () => {
  const registry = new AutomationCommandRegistryService(
    new ContainerNetworkAutomationCommandsService(),
    new GenericAutomationCommandsService(),
    new AiAutomationCommandsService(),
    { privileged: false } as never,
  );
  registry.onModuleInit();
  registry.register(
    new VisionAutomationCommandsService({} as never, {} as never).list(),
  );
  registry.register(
    new ScreenTextAutomationCommandsService({} as never).list(),
  );
  return registry;
};

const registry = commandRegistry();

/** What each command needs, for a registry that a spec fakes. */
export const needsOf = (uses: string) => registry.needsOf(uses);
