import { Module } from '@nestjs/common';
import { EnergyStationsController } from './energy-stations.controller';
import { EnergyStationsService } from './energy-stations.service';

@Module({
  controllers: [EnergyStationsController],
  providers: [EnergyStationsService],
  exports: [EnergyStationsService],
})
export class EnergyStationsModule {}
