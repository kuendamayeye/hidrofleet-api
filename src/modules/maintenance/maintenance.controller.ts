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
  CreateMaintenanceDto,
  UpdateMaintenanceDto,
} from './maintenance.dto';
import { MaintenanceService } from './maintenance.service';

@ApiTags('Maintenance')
@ApiBearerAuth()
@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get('summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.maintenance.summary(user.organizationId);
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('vehicleId') vehicleId?: string,
    @Query('search') search?: string,
  ) {
    return this.maintenance.list(user.organizationId, {
      status,
      vehicleId,
      search,
    });
  }

  @Roles('administrator', 'fleet_manager', 'operations_manager')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateMaintenanceDto) {
    return this.maintenance.create(user.organizationId, dto);
  }

  @Roles('administrator', 'fleet_manager', 'operations_manager')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateMaintenanceDto,
  ) {
    return this.maintenance.update(user.organizationId, id, dto);
  }

  @Roles('administrator', 'fleet_manager')
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.maintenance.remove(user.organizationId, id);
  }
}
