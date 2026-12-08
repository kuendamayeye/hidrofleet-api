import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators';
import { AuthUser } from '../../common/types';
import { InsightsService } from './insights.service';

@ApiTags('Insights')
@ApiBearerAuth()
@Controller('insights')
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}

  @Get('overview')
  overview(@CurrentUser() user: AuthUser) {
    return this.insights.overview(user.organizationId);
  }

  @Get('backhaul')
  backhaul(@CurrentUser() user: AuthUser) {
    return this.insights.backhaul(user.organizationId);
  }

  @Get('station-opportunities')
  stationOpportunities(
    @CurrentUser() user: AuthUser,
    @Query('usableRangeKm') usableRangeKm?: string,
  ) {
    const parsed = Number(usableRangeKm);
    return this.insights.stationOpportunities(
      user.organizationId,
      Number.isFinite(parsed) && parsed > 0 ? parsed : 380,
    );
  }

  @Get('risks')
  risks(@CurrentUser() user: AuthUser) {
    return this.insights.risks(user.organizationId);
  }
}
