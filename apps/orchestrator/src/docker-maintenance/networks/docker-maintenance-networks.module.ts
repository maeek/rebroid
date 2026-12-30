import { Module } from '@nestjs/common';
import { DockerMaintenanceNetworksController } from './controllers/docker-maintenance-networks.controller';

@Module({
  controllers: [DockerMaintenanceNetworksController],
})
export class DockerMaintenanceNetworksModule {}
