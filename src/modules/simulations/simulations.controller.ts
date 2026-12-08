import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/decorators';
import { AuthUser } from '../../common/types';
import {
  CalculateSimulationDto,
  CreateScenarioDto,
  SaveSimulationDto,
} from './simulations.dto';
import { SimulationsService } from './simulations.service';

@ApiTags('Simulations & Scenarios')
@ApiBearerAuth()
@Controller('simulations')
export class SimulationsController {
  constructor(private readonly simulations: SimulationsService) {}

  @Post('calculate')
  calculate(@CurrentUser() user: AuthUser, @Body() dto: CalculateSimulationDto) {
    return this.simulations.calculate(dto, user.organizationId);
  }

  @Get('scenarios')
  scenarios(@CurrentUser() user: AuthUser) {
    return this.simulations.scenarios(user.organizationId);
  }

  @Roles('administrator', 'fleet_manager', 'energy_analyst')
  @Post('scenarios')
  createScenario(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateScenarioDto,
  ) {
    return this.simulations.createScenario(dto, user);
  }

  @Roles('administrator', 'fleet_manager', 'energy_analyst')
  @Delete('scenarios/:id')
  removeScenario(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.simulations.removeScenario(user.organizationId, id, user);
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('search') search?: string,
    @Query('tag') tag?: string,
  ) {
    return this.simulations.list(user.organizationId, { search, tag });
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.simulations.detail(user.organizationId, id);
  }

  @Roles('administrator', 'fleet_manager', 'operations_manager', 'energy_analyst')
  @Post()
  save(@CurrentUser() user: AuthUser, @Body() dto: SaveSimulationDto) {
    return this.simulations.save(dto, user);
  }

  @Roles('administrator', 'fleet_manager', 'energy_analyst')
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.simulations.remove(user.organizationId, id, user);
  }
}
