import { SettingsSubscribers } from '../settings/settings-subscribers';
import type {
  ChangeBus,
  ChangeListener,
  ChangeTopic,
} from './contracts/change-bus.port';

export class InProcessChangeBus implements ChangeBus {
  private readonly subscribers = new SettingsSubscribers<
    Parameters<ChangeListener>
  >(InProcessChangeBus.name);

  publish(topic: ChangeTopic, ownerUserId: string | null = null) {
    this.subscribers.notify([topic, ownerUserId]);
  }

  subscribe(listener: ChangeListener) {
    return this.subscribers.subscribe((change) => listener(...change));
  }
}
