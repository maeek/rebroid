import { Injectable, Logger } from '@nestjs/common';
import {
  EngineEvents,
  EngineInventory,
  localEngineSource,
  openEngineEvents,
} from '@rebroid/engine-adapter';
import { DockerEngineService } from '../engine/services/docker-engine.service';

/** The lists of the engine on Rebroid's own host. */
@Injectable()
export class DockerInventoryService extends EngineInventory {
  private readonly events: EngineEvents;

  constructor(engine: DockerEngineService) {
    const events = new EngineEvents(
      openEngineEvents(engine),
      new Logger(DockerInventoryService.name),
    );
    super(localEngineSource(engine, events));
    this.events = events;
  }

  /** Opens the Docker events stream and keeps it open until `unwatch`. */
  watch() {
    this.events.start();
  }

  unwatch() {
    this.events.stop();
  }
}
