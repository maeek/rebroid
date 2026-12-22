import { SettingsSubscribers } from '../settings/settings-subscribers';
import type {
  ChangeBus,
  ChangeListener,
  ChangeReach,
  ChangeTopic,
} from './contracts/change-bus.port';

export class InProcessChangeBus implements ChangeBus {
  private readonly subscribers = new SettingsSubscribers<
    Parameters<ChangeListener>
  >(InProcessChangeBus.name);

  publish(topic: ChangeTopic, reach: ChangeReach) {
    this.subscribers.notify([topic, reach]);
  }

  subscribe(listener: ChangeListener) {
    return this.subscribers.subscribe((change) => listener(...change));
  }
}
