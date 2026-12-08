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
  CreateRefuelDto,
  CreateTripDto,
  UpdateTripDto,
  UpdateTripStatusDto,
} from './trips.dto';
import { TripsService } from './trips.service';

@ApiTags('Trips & Operations')
@ApiBearerAuth()
@Controller('trips')
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  @Get('options')
  options(@CurrentUser() user: AuthUser) {
    return this.trips.options(user.organizationId);
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('vehicleId') vehicleId?: string,
    @Query('driverId') driverId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
  ) {
    return this.trips.list(user.organizationId, {
      status,
      vehicleId,
      driverId,
      from,
      to,
      search,
      limit,
    });
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.trips.detail(user.organizationId, id);
  }

  @Roles('administrator', 'fleet_manager', 'operations_manager')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTripDto) {
    return this.trips.create(user.organizationId, dto, user);
  }

  @Roles('administrator', 'fleet_manager', 'operations_manager')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateTripDto,
  ) {
    return this.trips.update(user.organizationId, id, dto);
  }

  @Roles('administrator', 'fleet_manager', 'operations_manager')
  @Patch(':id/status')
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateTripStatusDto,
  ) {
    return this.trips.updateStatus(
      user.organizationId,
      id,
      dto.status,
      dto.note,
    );
  }

  @Roles('administrator', 'fleet_manager', 'operations_manager')
  @Post(':id/refuels')
  addRefuel(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreateRefuelDto,
  ) {
    return this.trips.addRefuel(user.organizationId, id, dto);
  }

  @Roles('administrator', 'operations_manager')
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.trips.remove(user.organizationId, id);
  }
}
