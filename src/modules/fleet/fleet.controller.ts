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
  CreateVehicleDto,
  ImportVehiclesDto,
  UpdateVehicleDto,
} from './fleet.dto';
import { FleetService } from './fleet.service';

@ApiTags('Fleet')
@ApiBearerAuth()
@Controller('fleet')
export class FleetController {
  constructor(private readonly fleet: FleetService) {}

  @Get('options')
  options(@CurrentUser() user: AuthUser) {
    return this.fleet.options(user.organizationId);
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('energySource') energySource?: string,
    @Query('search') search?: string,
    @Query('includeArchived') includeArchived?: string,
  ) {
    return this.fleet.list(user.organizationId, {
      status,
      energySource,
      search,
      includeArchived,
    });
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.fleet.detail(user.organizationId, id);
  }

  @Roles('administrator', 'fleet_manager')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateVehicleDto) {
    return this.fleet.create(user.organizationId, dto);
  }

  @Roles('administrator', 'fleet_manager')
  @Post('import')
  import(@CurrentUser() user: AuthUser, @Body() dto: ImportVehiclesDto) {
    return this.fleet.import(user.organizationId, dto);
  }

  @Roles('administrator', 'fleet_manager')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateVehicleDto,
  ) {
    return this.fleet.update(user.organizationId, id, dto);
  }

  @Roles('administrator', 'fleet_manager')
  @Delete(':id')
  archive(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.fleet.archive(user.organizationId, id, user);
  }

  @Roles('administrator', 'fleet_manager')
  @Post(':id/restore')
  restore(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.fleet.restore(user.organizationId, id);
  }
}
