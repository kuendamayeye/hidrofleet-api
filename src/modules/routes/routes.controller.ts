import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/decorators';
import { AuthUser } from '../../common/types';
import {
  CreateRouteDto,
  EstimateRouteDto,
  UpdateRouteDto,
} from './routes.dto';
import { RoutesService } from './routes.service';

@ApiTags('Routes & Geospatial Network')
@ApiBearerAuth()
@Controller('routes')
export class RoutesController {
  constructor(private readonly routes: RoutesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.routes.list(user.organizationId);
  }

  @Post('estimate')
  estimate(@CurrentUser() user: AuthUser, @Body() dto: EstimateRouteDto) {
    return this.routes.estimate(user.organizationId, dto);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.routes.detail(user.organizationId, id);
  }

  @Roles('administrator', 'fleet_manager', 'operations_manager', 'energy_analyst')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateRouteDto) {
    return this.routes.create(user.organizationId, dto, user);
  }

  @Roles('administrator', 'operations_manager')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateRouteDto,
  ) {
    return this.routes.update(user.organizationId, id, dto);
  }

  @Roles('administrator', 'operations_manager')
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.routes.remove(user.organizationId, id);
  }
}
