import { Inject, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  SETUP_STATE,
  type SetupState,
} from '../../setup-state/contracts/setup-state.port';
import { SetupStateModule } from '../../setup-state/setup-state.module';
import { EgressGateway } from './egress-gateway.entity';
import { EgressGatewaysRepository } from './egress-gateways.repository';

@Module({
  imports: [SetupStateModule, TypeOrmModule.forFeature([EgressGateway])],
  providers: [EgressGatewaysRepository],
  exports: [EgressGatewaysRepository],
})
export class EgressGatewaysPersistenceModule {
  constructor(
    @Inject(SETUP_STATE) setup: SetupState[],
    gateways: EgressGatewaysRepository,
  ) {
    setup.push(async () => ({ 'egress gateway': await gateways.count() }));
  }
}
