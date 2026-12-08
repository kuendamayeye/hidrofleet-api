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
import { CreateLocationDto } from './locations.dto';
import { LocationsService } from './locations.service';

@ApiTags('Locations')
@ApiBearerAuth()
@Controller('locations')
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('search') search?: string,
    @Query('type') type?: string,
  ) {
    return this.locations.list(user.organizationId, { search, type });
  }

  @Roles('administrator', 'fleet_manager', 'operations_manager')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateLocationDto) {
    return this.locations.create(user.organizationId, dto);
  }

  @Roles('administrator', 'fleet_manager', 'operations_manager')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreateLocationDto,
  ) {
    return this.locations.update(user.organizationId, id, dto);
  }

  @Roles('administrator', 'operations_manager')
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.locations.remove(user.organizationId, id);
  }
}
