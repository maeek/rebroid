import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { EgressGateway } from './egress-gateway.entity';

export type NewEgressGateway = Pick<
  EgressGateway,
  | 'id'
  | 'name'
  | 'containerName'
  | 'lastContainerId'
  | 'egressNetworkName'
  | 'gatewayIp'
  | 'routeTableSlot'
>;

type EgressGatewayChanges = Partial<
  Pick<
    EgressGateway,
    | 'name'
    | 'containerName'
    | 'lastContainerId'
    | 'gatewayIp'
    | 'lastExitIp'
    | 'lastExitCountry'
    | 'lastTestedAt'
    | 'keepAttached'
  >
>;

const sqliteConstraintMessage = (error: unknown) => {
  const message = error instanceof Error ? error.message : '';
  return /constraint failed/i.test(message) ? message : null;
};

/** Gateway columns with a unique constraint: one gateway per name, container and route table slot. */
type EgressGatewayUniqueColumn = 'name' | 'containerName' | 'routeTableSlot';

/** The unique gateway column another gateway already holds; null for any other error. */
export const uniqueViolationColumn = (
  error: unknown,
): EgressGatewayUniqueColumn | null => {
  const match = /UNIQUE constraint failed: egress_gateways\.(\w+)/i.exec(
    sqliteConstraintMessage(error) ?? '',
  );
  const column = match?.[1];
  return column === 'name' ||
    column === 'containerName' ||
    column === 'routeTableSlot'
    ? column
    : null;
};

/** A device still references the gateway. */
export const isReferenceViolation = (error: unknown) =>
  /FOREIGN KEY constraint failed/i.test(sqliteConstraintMessage(error) ?? '');

@Injectable()
export class EgressGatewaysRepository {
  constructor(
    @InjectRepository(EgressGateway)
    private readonly gateways: Repository<EgressGateway>,
  ) {}

  count() {
    return this.gateways.count();
  }

  list() {
    return this.gateways.find({ order: { name: 'ASC', id: 'ASC' } });
  }

  findById(id: string) {
    return this.gateways.findOneBy({ id });
  }

  findByIds(ids: readonly string[]) {
    return ids.length
      ? this.gateways.find({
          select: { id: true, name: true },
          where: { id: In([...ids]) },
        })
      : Promise.resolve([]);
  }

  findByName(name: string) {
    return this.gateways.findOneBy({ name });
  }

  findByContainerName(containerName: string) {
    return this.gateways.findOneBy({ containerName });
  }

  async usedRouteTableSlots() {
    const rows = await this.gateways.find({ select: { routeTableSlot: true } });
    return rows.map(({ routeTableSlot }) => routeTableSlot);
  }

  async insert(gateway: NewEgressGateway) {
    await this.gateways.insert({ ...gateway, sourceType: 'container' });
    return this.gateways.findOneByOrFail({ id: gateway.id });
  }

  async update(id: string, changes: EgressGatewayChanges) {
    await this.gateways.update({ id }, changes);
  }

  /** Throws a reference violation while a device still uses the gateway. */
  async delete(id: string) {
    await this.gateways.delete({ id });
  }
}
