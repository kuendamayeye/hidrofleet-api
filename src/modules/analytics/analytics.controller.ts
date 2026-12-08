import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators';
import { AuthUser } from '../../common/types';
import { AnalyticsQuery, AnalyticsService } from './analytics.service';

type RawQuery = Record<string, string | undefined>;

function text(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function numeric(value: string | undefined, fallback?: number): number | undefined {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(value: string | undefined, fallback = false): boolean {
  if (value === undefined) return fallback;
  return value === 'true' || value === '1';
}

@ApiTags('Analytics')
@ApiBearerAuth()
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  private query(raw: RawQuery): AnalyticsQuery {
    return {
      period: text(raw.period),
      from: text(raw.from),
      to: text(raw.to),
      vehicleId: text(raw.vehicleId),
      energyType: text(raw.energyType),
      cargo: text(raw.cargo),
      region: text(raw.region),
    };
  }

  @Get('dashboard')
  dashboard(@CurrentUser() user: AuthUser, @Query() raw: RawQuery) {
    return this.analytics.dashboard(user.organizationId, this.query(raw));
  }

  @Get('detailed')
  detailed(@CurrentUser() user: AuthUser, @Query() raw: RawQuery) {
    return this.analytics.detailed(user.organizationId, this.query(raw));
  }

  @Get('fleet-comparison')
  fleetComparison(@Query() raw: RawQuery) {
    return this.analytics.fleetComparison({
      fleetSize: numeric(raw.fleetSize),
      tripsPerWeek: numeric(raw.tripsPerWeek),
      distanceKm: numeric(raw.distanceKm),
      returnJourney: bool(raw.returnJourney, true),
      cargoWeightT: numeric(raw.cargoWeightT),
      workingWeeksPerYear: numeric(raw.workingWeeksPerYear),
      dieselConsumptionL100km: numeric(raw.dieselConsumptionL100km),
      hydrogenConsumptionKg100km: numeric(raw.hydrogenConsumptionKg100km),
      dieselPriceAoaPerL: numeric(raw.dieselPriceAoaPerL),
      hydrogenPriceAoaPerKg: numeric(raw.hydrogenPriceAoaPerKg),
      dieselMaintenanceAoaPerKm: numeric(raw.dieselMaintenanceAoaPerKm),
      hydrogenMaintenanceAoaPerKm: numeric(raw.hydrogenMaintenanceAoaPerKm),
      dieselTtwKgPerL: numeric(raw.dieselTtwKgPerL),
      dieselWtwKgPerL: numeric(raw.dieselWtwKgPerL),
      hydrogenWtwKgPerKg: numeric(raw.hydrogenWtwKgPerKg),
      stationDailyCapacityKg: numeric(raw.stationDailyCapacityKg),
      truckRangeKm: numeric(raw.truckRangeKm),
    });
  }

  @Get('transition-plan')
  transitionPlan(@Query() raw: RawQuery) {
    return this.analytics.transitionPlan({
      fleetSize: numeric(raw.fleetSize),
      targetAdoptionPct: numeric(raw.targetAdoptionPct),
      annualKmPerVehicle: numeric(raw.annualKmPerVehicle),
      dieselConsumptionL100km: numeric(raw.dieselConsumptionL100km),
      hydrogenConsumptionKg100km: numeric(raw.hydrogenConsumptionKg100km),
      dieselPriceAoaPerL: numeric(raw.dieselPriceAoaPerL),
      hydrogenPriceAoaPerKg: numeric(raw.hydrogenPriceAoaPerKg),
      dieselTruckCostAoa: numeric(raw.dieselTruckCostAoa),
      hydrogenTruckCostAoa: numeric(raw.hydrogenTruckCostAoa),
      stationCapexAoa: numeric(raw.stationCapexAoa),
      stationDailyCapacityKg: numeric(raw.stationDailyCapacityKg),
      years: numeric(raw.years),
      rampYears: numeric(raw.rampYears),
      dieselMaintenanceAoaPerKm: numeric(raw.dieselMaintenanceAoaPerKm),
      hydrogenMaintenanceAoaPerKm: numeric(raw.hydrogenMaintenanceAoaPerKm),
      dieselTtwKgPerL: numeric(raw.dieselTtwKgPerL),
      dieselWtwKgPerL: numeric(raw.dieselWtwKgPerL),
      hydrogenWtwKgPerKg: numeric(raw.hydrogenWtwKgPerKg),
    });
  }

  @Get('energy-forecast')
  energyForecast(@Query() raw: RawQuery) {
    return this.analytics.energyForecast({
      fleetSize: numeric(raw.fleetSize),
      tripsPerWeek: numeric(raw.tripsPerWeek),
      distanceKm: numeric(raw.distanceKm),
      returnJourney: bool(raw.returnJourney, true),
      dieselConsumptionL100km: numeric(raw.dieselConsumptionL100km),
      hydrogenConsumptionKg100km: numeric(raw.hydrogenConsumptionKg100km),
      adoptionPct: numeric(raw.adoptionPct),
      workingWeeksPerYear: numeric(raw.workingWeeksPerYear),
    });
  }

  @Get('energy-prices')
  energyPrices(@CurrentUser() user: AuthUser) {
    return this.analytics.energyPrices(user.organizationId);
  }

  @Get('regions')
  regions(@CurrentUser() user: AuthUser) {
    return this.analytics.regions(user.organizationId);
  }
}
