import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators';
import { AuthUser } from '../../common/types';
import { MetaService } from './meta.service';

@ApiTags('Meta & Assumptions')
@ApiBearerAuth()
@Controller('meta')
export class MetaController {
  constructor(private readonly meta: MetaService) {}

  @Get()
  overview(@CurrentUser() user: AuthUser) {
    return this.meta.overview(user.organizationId);
  }

  @Get('prices')
  prices(@CurrentUser() user: AuthUser) {
    return this.meta.energyPrices(user.organizationId);
  }

  @Get('options')
  options(@CurrentUser() user: AuthUser) {
    return this.meta.options(user.organizationId);
  }

  @Get('simulation-defaults')
  simulationDefaults(
    @CurrentUser() user: AuthUser,
    @Query('vehicleId') vehicleId?: string,
    @Query('routeId') routeId?: string,
    @Query('cargoWeightT') cargoWeightT?: string,
    @Query('returnJourney') returnJourney?: string,
    @Query('trips') trips?: string,
  ) {
    return this.meta.simulationDefaults(user.organizationId, {
      vehicleId,
      routeId,
      cargoWeightT: cargoWeightT === undefined ? undefined : Number(cargoWeightT),
      returnJourney: returnJourney !== 'false',
      trips: trips === undefined ? undefined : Number(trips),
    });
  }
}
