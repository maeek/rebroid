import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EgressGateway } from './egress-gateway.entity';
import { EgressGatewaysRepository } from './egress-gateways.repository';

@Module({
  imports: [TypeOrmModule.forFeature([EgressGateway])],
  providers: [EgressGatewaysRepository],
  exports: [EgressGatewaysRepository],
})
export class EgressGatewaysPersistenceModule {}
