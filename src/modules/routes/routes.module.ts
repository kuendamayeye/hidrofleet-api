import { Module } from '@nestjs/common';
import { RoutingService } from './routing.service';
import { RoutesController } from './routes.controller';
import { RoutesService } from './routes.service';

@Module({
  controllers: [RoutesController],
  providers: [RoutesService, RoutingService],
  exports: [RoutesService, RoutingService],
})
export class RoutesModule {}
