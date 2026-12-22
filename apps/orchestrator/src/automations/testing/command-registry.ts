import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { GenericAutomationCommandsService } from '../commands/generic-automation-commands.service';

/** The real registry, without the network and AI commands. */
export const commandRegistry = () => {
  const none = { list: () => [] };
  const registry = new AutomationCommandRegistryService(
    none as never,
    new GenericAutomationCommandsService(),
    none as never,
    { privileged: false } as never,
  );
  registry.onModuleInit();
  return registry;
};

const registry = commandRegistry();

/** What each command needs, for a registry that a spec fakes. */
export const needsOf = (uses: string) => registry.needsOf(uses);
