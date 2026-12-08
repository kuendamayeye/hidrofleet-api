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
import { GenerateReportDto } from './reports.dto';
import { ReportsService } from './reports.service';

@ApiTags('Reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('types')
  types() {
    return [
      { value: 'fleet_performance', label: 'Fleet performance' },
      { value: 'energy_consumption', label: 'Energy consumption' },
      { value: 'diesel_hydrogen_comparison', label: 'Diesel vs hydrogen comparison' },
      { value: 'hydrogen_demand', label: 'Hydrogen demand forecast' },
      { value: 'infrastructure_readiness', label: 'Hydrogen infrastructure readiness' },
      { value: 'financial_summary', label: 'Financial summary' },
      { value: 'environmental_impact', label: 'Environmental impact' },
    ];
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('type') type?: string,
    @Query('search') search?: string,
  ) {
    return this.reports.list(user.organizationId, { type, search });
  }

  @Roles(
    'administrator',
    'fleet_manager',
    'operations_manager',
    'energy_analyst',
  )
  @Post('generate')
  generate(@CurrentUser() user: AuthUser, @Body() dto: GenerateReportDto) {
    return this.reports.generate(user.organizationId, user.id, dto);
  }

  @Get(':id/export')
  exportCsv(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.reports.exportCsv(user.organizationId, id);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.reports.detail(user.organizationId, id);
  }

  @Roles('administrator', 'fleet_manager', 'energy_analyst')
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.reports.remove(user.organizationId, id);
  }
}
