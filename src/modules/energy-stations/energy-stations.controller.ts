import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/decorators';
import { AuthUser } from '../../common/types';
import {
  CreateStationDto,
  FeasibilityDto,
  UpdateStationDto,
} from './energy-stations.dto';
import { EnergyStationsService } from './energy-stations.service';

@ApiTags('Energy Infrastructure')
@ApiBearerAuth()
@Controller('energy-stations')
export class EnergyStationsController {
  constructor(private readonly stations: EnergyStationsService) {}

  @Get('summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.stations.summary(user.organizationId);
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('energyType') energyType?: string,
    @Query('search') search?: string,
  ) {
    return this.stations.list(user.organizationId, {
      status,
      energyType,
      search,
    });
  }

  @Post('feasibility')
  feasibility(@CurrentUser() user: AuthUser, @Body() dto: FeasibilityDto) {
    return this.stations.feasibility(user.organizationId, dto);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.stations.detail(user.organizationId, id);
  }

  @Roles('administrator', 'energy_analyst')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateStationDto) {
    return this.stations.create(user.organizationId, dto);
  }

  @Roles('administrator', 'energy_analyst')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateStationDto,
  ) {
    return this.stations.update(user.organizationId, id, dto);
  }

  @Roles('administrator', 'energy_analyst')
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.stations.remove(user.organizationId, id);
  }
}
