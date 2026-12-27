import { InventoryReadModel } from '../inventory/inventory-read-model.service';

/** The real scope rules without a host, where every machine belongs to this user. */
export const scopeModel = (ownerUserId: string | null) =>
  new InventoryReadModel(
    { list: () => [], isLoaded: () => true, subscribe: () => () => undefined },
    {} as never,
    { subscribe: () => () => undefined },
    { ownerOf: () => ownerUserId },
  );
