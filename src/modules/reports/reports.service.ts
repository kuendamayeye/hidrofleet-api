import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EnergyStation,
  MaintenanceRecord,
  Report,
  Route,
  StationStatus,
  Trip,
  User,
  Vehicle,
} from '../../common/types';
import { nowIso } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { EnergyStationsService } from '../energy-stations/energy-stations.service';
import { newId } from '../../common/utils';

export const REPORT_TYPES = [
  'fleet_performance',
  'energy_consumption',
  'diesel_hydrogen_comparison',
  'hydrogen_demand',
  'infrastructure_readiness',
  'financial_summary',
  'environmental_impact',
] as const;

export type ReportType = (typeof REPORT_TYPES)[number];

const REPORT_LABELS: Record<ReportType, string> = {
  fleet_performance: 'Fleet performance',
  energy_consumption: 'Energy consumption',
  diesel_hydrogen_comparison: 'Diesel vs hydrogen comparison',
  hydrogen_demand: 'Hydrogen demand forecast',
  infrastructure_readiness: 'Hydrogen infrastructure readiness',
  financial_summary: 'Financial summary',
  environmental_impact: 'Environmental impact',
};

export interface ReportRange {
  from: string;
  to: string;
  label: string;
  days: number;
}

export interface ReportChartSeries {
  key: string;
  label: string;
  color?: string;
}

export interface ReportChart {
  kind: 'line' | 'bar' | 'pie' | 'area';
  title: string;
  description?: string;
  data: Record<string, unknown>[];
  xKey: string;
  series: ReportChartSeries[];
  unit?: string;
}

export interface ReportTable {
  title: string;
  description?: string;
  columns: { key: string; label: string; align?: 'left' | 'right' }[];
  rows: Record<string, unknown>[];
}

export interface ReportSection {
  title: string;
  body: string;
  bullets?: string[];
}

export interface ReportPayload {
  type: ReportType;
  title: string;
  periodStart: string;
  periodEnd: string;
  range: ReportRange;
  generatedAt: string;
  generatedBy: { id: string; name: string };
  summary: string;
  highlights: { label: string; value: string; note?: string }[];
  sections: ReportSection[];
  tables: ReportTable[];
  charts: ReportChart[];
  assumptions: { label: string; value: string; note?: string }[];
  sources: string[];
  notes: string[];
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly analytics: AnalyticsService,
    private readonly stations: EnergyStationsService,
  ) {}

  private resolveRange(from?: string, to?: string): ReportRange {
    const end = to ? new Date(to) : new Date();
    if (Number.isNaN(end.getTime())) throw new BadRequestException('Invalid period end');
    const start = from ? new Date(from) : new Date(end.getTime() - 29 * 86400_000);
    if (Number.isNaN(start.getTime())) throw new BadRequestException('Invalid period start');
    if (start.getTime() > end.getTime()) {
      throw new BadRequestException('Period start must be before period end');
    }
    const days = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400_000));
    return {
      from: start.toISOString(),
      to: end.toISOString(),
      label: `${start.toLocaleDateString('en-GB')} – ${end.toLocaleDateString('en-GB')}`,
      days,
    };
  }

  private user(organizationId: string, id: string) {
    const user = this.db.findById<User>('users', id);
    return {
      id,
      name:
        user && user.organizationId === organizationId ? user.fullName : 'HYDROFLEET',
    };
  }

  private trips(organizationId: string, range: ReportRange): Trip[] {
    return this.db
      .collection('trips')
      .filter(
        (trip) =>
          trip.organizationId === organizationId &&
          new Date(trip.plannedDeparture).getTime() >= new Date(range.from).getTime() &&
          new Date(trip.plannedDeparture).getTime() <= new Date(range.to).getTime(),
      );
  }

  private buildPayload(
    organizationId: string,
    type: ReportType,
    range: ReportRange,
    title: string | undefined,
    userId: string,
  ): ReportPayload {
    const detailed = this.analytics.detailed(organizationId, {
      period: 'custom',
      from: range.from,
      to: range.to,
    });
    const dashboard = this.analytics.dashboard(organizationId, {
      period: 'custom',
      from: range.from,
      to: range.to,
    });
    const trips = this.trips(organizationId, range);
    const vehicles = this.db
      .collection('vehicles')
      .filter(
        (vehicle) =>
          vehicle.organizationId === organizationId &&
          vehicle.status !== 'archived',
      );
    const stations = this.db
      .collection('stations')
      .filter((station) => station.organizationId === organizationId);
    const maintenance = this.db
      .collection('maintenance')
      .filter((record) => record.organizationId === organizationId);
    const base = {
      type,
      title: title?.trim() || `${REPORT_LABELS[type]} — ${range.label}`,
      periodStart: range.from,
      periodEnd: range.to,
      range,
      generatedAt: nowIso(),
      generatedBy: this.user(organizationId, userId),
      sources: [
        'HYDROFLEET synthetic demonstration dataset (seeded operational records).',
        'IPCC combustion factors for diesel TTW; JEC well-to-wheel estimate for diesel WTW.',
        'Hydrogen pathway factors are planning assumptions, not measured Angolan values.',
        'Route distances: OSRM road geometry for the demo Luanda–Huambo corridor; other corridors may use labelled geodesic estimates.',
        'Energy prices are synthetic organisational assumptions; hydrogen is priced per kilogram.',
      ],
      notes: [
        'All operational values are derived from synthetic demonstration data and are not real Kwanza Logistics results.',
        'Proposed and simulated hydrogen stations are planning assumptions and are not operational infrastructure.',
        'Tank-to-wheel (TTW) emissions exclude fuel production; well-to-wheel (WTW) includes it.',
        'Hydrogen fuel-cell operation is zero TTW CO₂ but not zero lifecycle emissions.',
      ],
    };

    switch (type) {
      case 'fleet_performance':
        return this.fleetPerformance(base, detailed, dashboard, vehicles, maintenance);
      case 'energy_consumption':
        return this.energyConsumption(base, detailed, dashboard, vehicles);
      case 'diesel_hydrogen_comparison':
        return this.dieselHydrogen(base, organizationId);
      case 'hydrogen_demand':
        return this.hydrogenDemand(base, organizationId, detailed, stations);
      case 'infrastructure_readiness':
        return this.infrastructure(base, organizationId, stations);
      case 'financial_summary':
        return this.financial(base, detailed, vehicles);
      case 'environmental_impact':
        return this.environmental(base, detailed);
      default:
        return this.fleetPerformance(base, detailed, dashboard, vehicles, maintenance);
    }
  }

  private fleetPerformance(
    base: Omit<ReportPayload, 'summary' | 'highlights' | 'sections' | 'tables' | 'charts' | 'assumptions'>,
    detailed: ReturnType<AnalyticsService['detailed']>,
    dashboard: ReturnType<AnalyticsService['dashboard']>,
    vehicles: Vehicle[],
    maintenance: MaintenanceRecord[],
  ): ReportPayload {
    const overdue = maintenance.filter(
      (record) =>
        record.status === 'overdue' ||
        (record.status === 'scheduled' &&
          new Date(record.scheduledDate).getTime() < Date.now()),
    );
    const operational = detailed.operational;
    return {
      ...base,
      summary: `The operating fleet completed ${operational.trips} trips over ${base.range.days} days, covering ${operational.totalDistanceKm.toLocaleString('en-US')} km at ${operational.onTimePct}% on-time performance. Availability was ${operational.availabilityPct}% with ${overdue.length} overdue maintenance item(s).`,
      highlights: [
        { label: 'Trips completed', value: String(operational.trips) },
        { label: 'Distance', value: `${operational.totalDistanceKm.toLocaleString('en-US')} km` },
        { label: 'On-time performance', value: `${operational.onTimePct}%` },
        { label: 'Fleet availability', value: `${operational.availabilityPct}%` },
        { label: 'Average load factor', value: `${operational.averageLoadFactorPct}%` },
        { label: 'Overdue maintenance', value: String(overdue.length), note: 'Requires action' },
      ],
      sections: [
        {
          title: 'Operating context',
          body: `The analysis covers ${vehicles.length} active vehicles across ${dashboard.fleetByProvince.length} provinces. ${dashboard.fleet.hydrogen} hydrogen, ${dashboard.fleet.diesel} diesel and ${dashboard.fleet.hybrid} hybrid unit(s) are represented.`,
          bullets: [
            'Utilisation is the share of active vehicles that completed at least one trip in the period.',
            'Availability excludes vehicles in maintenance; it is not a workshop-level reliability metric.',
          ],
        },
        {
          title: 'Maintenance exposure',
          body: `${overdue.length} maintenance record(s) are overdue or past their scheduled date. The remaining ${maintenance.filter((record) => record.status === 'scheduled').length} scheduled record(s) are tracked in the maintenance workspace.`,
        },
      ],
      tables: [
        {
          title: 'Top routes by distance',
          columns: [
            { key: 'name', label: 'Route' },
            { key: 'trips', label: 'Trips', align: 'right' },
            { key: 'distanceKm', label: 'Distance (km)', align: 'right' },
            { key: 'costAoa', label: 'Operating cost (AOA)', align: 'right' },
            { key: 'co2TtwKg', label: 'CO₂ TTW (kg)', align: 'right' },
          ],
          rows: detailed.charts.byRoute.slice(0, 8),
        },
        {
          title: 'Vehicle performance',
          columns: [
            { key: 'code', label: 'Vehicle' },
            { key: 'energySource', label: 'Energy' },
            { key: 'trips', label: 'Trips', align: 'right' },
            { key: 'distanceKm', label: 'Distance (km)', align: 'right' },
            { key: 'costAoa', label: 'Cost (AOA)', align: 'right' },
          ],
          rows: detailed.charts.byVehicle.slice(0, 8),
        },
      ],
      charts: [
        {
          kind: 'line',
          title: 'Monthly operating distance',
          xKey: 'label',
          unit: 'km',
          series: [{ key: 'distanceKm', label: 'Distance', color: '#20A6A1' }],
          data: detailed.charts.monthlyTrend,
        },
        {
          kind: 'bar',
          title: 'Trips by route',
          xKey: 'name',
          series: [{ key: 'trips', label: 'Trips', color: '#102A36' }],
          data: detailed.charts.byRoute,
        },
      ],
      assumptions: [
        { label: 'Period', value: base.range.label },
        { label: 'On-time definition', value: 'Planned arrival met or departure completed without delay flag' },
        { label: 'Distance basis', value: 'Loaded trip distance multiplied by journey legs (return trips count twice)' },
      ],
    };
  }

  private energyConsumption(
    base: Omit<ReportPayload, 'summary' | 'highlights' | 'sections' | 'tables' | 'charts' | 'assumptions'>,
    detailed: ReturnType<AnalyticsService['detailed']>,
    dashboard: ReturnType<AnalyticsService['dashboard']>,
    vehicles: Vehicle[],
  ): ReportPayload {
    const energy = detailed.energy;
    return {
      ...base,
      summary: `The fleet consumed ${energy.dieselL.toLocaleString('en-US')} L of diesel and ${energy.hydrogenKg.toLocaleString('en-US')} kg of hydrogen, totalling ${energy.totalEnergyKwh.toLocaleString('en-US')} kWh. Energy expenditure was ${energy.energyExpenditureAoa.toLocaleString('en-US')} AOA.`,
      highlights: [
        { label: 'Diesel consumed', value: `${energy.dieselL.toLocaleString('en-US')} L` },
        { label: 'Hydrogen consumed', value: `${energy.hydrogenKg.toLocaleString('en-US')} kg` },
        { label: 'Total energy', value: `${energy.totalEnergyKwh.toLocaleString('en-US')} kWh` },
        { label: 'Energy expenditure', value: `${energy.energyExpenditureAoa.toLocaleString('en-US')} AOA` },
        { label: 'Diesel intensity', value: `${energy.dieselEfficiencyL100km} L/100 km` },
        { label: 'Hydrogen intensity', value: `${energy.hydrogenEfficiencyKg100km} kg/100 km` },
      ],
      sections: [
        {
          title: 'Energy mix',
          body: `${vehicles.filter((vehicle) => vehicle.energySource === 'hydrogen').length} hydrogen unit(s) and ${vehicles.filter((vehicle) => vehicle.energySource === 'diesel').length} diesel unit(s) operate in the current fleet. Hydrogen is measured and priced per kilogram, never per litre.`,
          bullets: [
            'Diesel is converted at 9.96 kWh per litre and hydrogen at 33.33 kWh per kilogram for comparison only.',
            'Consumption intensity uses completed trip distance including return legs.',
          ],
        },
        {
          title: 'Hydrogen demand note',
          body: energy.hydrogenDemandNote,
        },
      ],
      tables: [
        {
          title: 'Energy by vehicle',
          columns: [
            { key: 'code', label: 'Vehicle' },
            { key: 'energySource', label: 'Energy' },
            { key: 'distanceKm', label: 'Distance (km)', align: 'right' },
            { key: 'dieselL', label: 'Diesel (L)', align: 'right' },
            { key: 'hydrogenKg', label: 'Hydrogen (kg)', align: 'right' },
            { key: 'costAoa', label: 'Cost (AOA)', align: 'right' },
          ],
          rows: detailed.charts.byVehicle,
        },
        {
          title: 'Representative cost per 100 km',
          columns: [
            { key: 'energy', label: 'Energy' },
            { key: 'consumption', label: 'Consumption' },
            { key: 'price', label: 'Assumed price' },
            { key: 'cost', label: 'Cost per 100 km (AOA)', align: 'right' },
          ],
          rows: [
            {
              energy: 'Diesel',
              consumption: `${dashboard.costPer100Km.dieselLitres} L`,
              price: `${dashboard.costPer100Km.dieselPrice.toLocaleString('en-US')} AOA/L`,
              cost: dashboard.costPer100Km.dieselAoa.toLocaleString('en-US'),
            },
            {
              energy: 'Hydrogen',
              consumption: `${dashboard.costPer100Km.hydrogenKg} kg`,
              price: `${dashboard.costPer100Km.hydrogenPrice.toLocaleString('en-US')} AOA/kg`,
              cost: dashboard.costPer100Km.hydrogenAoa.toLocaleString('en-US'),
            },
          ],
        },
      ],
      charts: [
        {
          kind: 'line',
          title: 'Monthly diesel and hydrogen consumption',
          xKey: 'label',
          series: [
            { key: 'dieselL', label: 'Diesel (L)', color: '#D97706' },
            { key: 'hydrogenKg', label: 'Hydrogen (kg)', color: '#27AE83' },
          ],
          data: detailed.charts.monthlyTrend,
        },
        {
          kind: 'bar',
          title: 'Energy cost by vehicle',
          xKey: 'code',
          unit: 'AOA',
          series: [{ key: 'costAoa', label: 'Operating cost', color: '#20A6A1' }],
          data: detailed.charts.byVehicle,
        },
      ],
      assumptions: [
        { label: 'Diesel energy content', value: '9.96 kWh/L' },
        { label: 'Hydrogen energy content', value: '33.33 kWh/kg' },
        { label: 'Diesel price', value: `${dashboard.costPer100Km.dieselPrice.toLocaleString('en-US')} AOA/L (synthetic assumption)` },
        { label: 'Hydrogen price', value: `${dashboard.costPer100Km.hydrogenPrice.toLocaleString('en-US')} AOA/kg (planning assumption)` },
      ],
    };
  }

  private dieselHydrogen(
    base: Omit<ReportPayload, 'summary' | 'highlights' | 'sections' | 'tables' | 'charts' | 'assumptions'>,
    organizationId: string,
  ): ReportPayload {
    const comparison = this.analytics.fleetComparison({});
    const scenarios = comparison.result.scenarios;
    const full = scenarios.find((scenario) => scenario.adoptionPct === 100);
    const stationSummary = this.stations.summary(organizationId);
    return {
      ...base,
      summary: `At 100% fleet adoption, the planning model projects ${full?.annual.hydrogenKg.toLocaleString('en-US') ?? '0'} kg/year of hydrogen demand, ${full?.co2AvoidedTtwKg.toLocaleString('en-US') ?? '0'} kg/year of avoided tank-to-wheel CO₂ and a ${full?.annualCostDeltaVsDieselAoa.toLocaleString('en-US') ?? '0'} AOA annual operating-cost change versus diesel.`,
      highlights: [
        { label: 'Fleet size modelled', value: String(comparison.input.fleetSize) },
        { label: '100% adoption hydrogen demand', value: `${full?.annual.hydrogenKg.toLocaleString('en-US') ?? 0} kg/yr` },
        { label: '100% adoption CO₂ avoided TTW', value: `${full?.co2AvoidedTtwKg.toLocaleString('en-US') ?? 0} kg/yr` },
        { label: '100% adoption CO₂ avoided WTW', value: `${full?.co2AvoidedWtwKg.toLocaleString('en-US') ?? 0} kg/yr` },
        { label: 'Annual cost delta at 100%', value: `${full?.annualCostDeltaVsDieselAoa.toLocaleString('en-US') ?? 0} AOA` },
        { label: 'Operational hydrogen stations', value: String(stationSummary.hydrogenConfirmed), note: 'No operational hydrogen station on the demo corridor' },
      ],
      sections: [
        {
          title: 'Interpretation',
          body: 'This comparison is a route-level planning model, not a procurement recommendation. Hydrogen reduces tank-to-wheel CO₂ to zero but retains well-to-wheel emissions from production, compression and delivery.',
          bullets: [
            `The model assumes ${comparison.input.distanceKm} km per leg, ${comparison.input.tripsPerWeek} trips per week, a return journey and ${comparison.input.workingWeeksPerYear} working weeks per year.`,
            `Hydrogen station coverage is estimated from daily demand (${comparison.input.stationDailyCapacityKg} kg/day per station) and truck range (${comparison.input.truckRangeKm} km).`,
            `${stationSummary.hydrogenConfirmed} hydrogen station(s) are operational in the dataset; ${stationSummary.hydrogenProposed} proposed and ${stationSummary.hydrogenSimulated} simulated stations are not operational.`,
          ],
        },
        {
          title: 'Green premium',
          body: full && full.annualCostDeltaVsDieselAoa > 0
            ? 'The modelled hydrogen fleet carries a positive annual operating-cost premium at the configured prices. The transition case therefore depends on capital support, cheaper delivered hydrogen, or a carbon value not modelled here.'
            : 'The modelled hydrogen fleet is cost-neutral or cheaper to operate at the configured assumptions. This should be tested against supplier quotations before use.',
        },
      ],
      tables: [
        {
          title: 'Adoption scenarios',
          columns: [
            { key: 'adoptionPct', label: 'Hydrogen adoption (%)', align: 'right' },
            { key: 'hydrogenVehicles', label: 'H₂ vehicles', align: 'right' },
            { key: 'annualHydrogenKg', label: 'H₂ demand (kg/yr)', align: 'right' },
            { key: 'annualDieselAvoidedL', label: 'Diesel avoided (L/yr)', align: 'right' },
            { key: 'co2AvoidedTtwKg', label: 'CO₂ avoided TTW (kg/yr)', align: 'right' },
            { key: 'annualCostDeltaVsDieselAoa', label: 'Cost delta (AOA/yr)', align: 'right' },
            { key: 'stationsForDemand', label: 'Stations for demand', align: 'right' },
          ],
          rows: scenarios.map((scenario) => ({
            adoptionPct: scenario.adoptionPct,
            hydrogenVehicles: scenario.hydrogenVehicles,
            annualHydrogenKg: Math.round(scenario.annual.hydrogenKg),
            annualDieselAvoidedL: Math.round(scenario.annual.dieselAvoidedL),
            co2AvoidedTtwKg: Math.round(scenario.co2AvoidedTtwKg),
            annualCostDeltaVsDieselAoa: Math.round(scenario.annualCostDeltaVsDieselAoa),
            stationsForDemand: scenario.stationsForDemand,
          })),
        },
      ],
      charts: [
        {
          kind: 'bar',
          title: 'Annual cost versus diesel by adoption rate',
          xKey: 'adoptionPct',
          unit: 'AOA',
          series: [
            { key: 'annualCostDeltaVsDieselAoa', label: 'Cost delta vs diesel', color: '#D97706' },
          ],
          data: scenarios.map((scenario) => ({
            adoptionPct: `${scenario.adoptionPct}%`,
            annualCostDeltaVsDieselAoa: Math.round(scenario.annualCostDeltaVsDieselAoa),
          })),
        },
        {
          kind: 'bar',
          title: 'Annual CO₂ avoided by adoption rate',
          xKey: 'adoptionPct',
          unit: 'kg CO₂',
          series: [
            { key: 'co2AvoidedTtwKg', label: 'TTW avoided', color: '#20A6A1' },
            { key: 'co2AvoidedWtwKg', label: 'WTW avoided', color: '#27AE83' },
          ],
          data: scenarios.map((scenario) => ({
            adoptionPct: `${scenario.adoptionPct}%`,
            co2AvoidedTtwKg: Math.round(scenario.co2AvoidedTtwKg),
            co2AvoidedWtwKg: Math.round(scenario.co2AvoidedWtwKg),
          })),
        },
      ],
      assumptions: comparison.result.assumptions.map((item) => ({
        label: item.label,
        value: item.value,
      })),
    };
  }

  private hydrogenDemand(
    base: Omit<ReportPayload, 'summary' | 'highlights' | 'sections' | 'tables' | 'charts' | 'assumptions'>,
    organizationId: string,
    detailed: ReturnType<AnalyticsService['detailed']>,
    stations: EnergyStation[],
  ): ReportPayload {
    const forecast = this.analytics.energyForecast({ adoptionPct: 30 });
    const hydrogenStations = stations.filter(
      (station) => station.energyType === 'hydrogen',
    );
    const operational = hydrogenStations.filter((station) =>
      ['existing', 'confirmed'].includes(station.status),
    );
    return {
      ...base,
      summary: `At 30% adoption, the rule-based forecast projects ${Math.round(forecast.result.daily.hydrogenKg).toLocaleString('en-US')} kg/day, ${Math.round(forecast.result.weekly.hydrogenKg).toLocaleString('en-US')} kg/week and ${Math.round(forecast.result.annual.hydrogenKg).toLocaleString('en-US')} kg/year of hydrogen demand. Current-period recorded hydrogen consumption is ${detailed.energy.hydrogenKg.toLocaleString('en-US')} kg.`,
      highlights: [
        { label: 'Hydrogen vehicles at 30%', value: String(forecast.result.hydrogenVehicles) },
        { label: 'Daily demand', value: `${Math.round(forecast.result.daily.hydrogenKg).toLocaleString('en-US')} kg/day` },
        { label: 'Weekly demand', value: `${Math.round(forecast.result.weekly.hydrogenKg).toLocaleString('en-US')} kg/week` },
        { label: 'Annual demand', value: `${Math.round(forecast.result.annual.hydrogenKg).toLocaleString('en-US')} kg/year` },
        { label: 'Recorded period consumption', value: `${detailed.energy.hydrogenKg.toLocaleString('en-US')} kg` },
        { label: 'Operational hydrogen stations', value: String(operational.length) },
      ],
      sections: [
        {
          title: 'Forecast method',
          body: forecast.result.implementationNote,
          bullets: [
            `The forecast uses ${forecast.input.tripsPerWeek} trips per week per vehicle over ${forecast.input.distanceKm} km, with return journeys and ${forecast.input.workingWeeksPerYear} working weeks per year.`,
            'No machine-learning model is used. Results move directly with fleet size, trip frequency and consumption assumptions.',
          ],
        },
        {
          title: 'Infrastructure caveat',
          body: 'Demand can be forecast, but the corridor cannot currently be served by hydrogen infrastructure in this dataset. Proposed and simulated stations are planning placeholders only.',
        },
      ],
      tables: [
        {
          title: 'Demand by period',
          columns: [
            { key: 'period', label: 'Period' },
            { key: 'hydrogenKg', label: 'Hydrogen (kg)', align: 'right' },
            { key: 'energyKwh', label: 'Energy equivalent (kWh)', align: 'right' },
          ],
          rows: [
            { period: 'Daily', hydrogenKg: Math.round(forecast.result.daily.hydrogenKg), energyKwh: Math.round(forecast.result.daily.energyKwh) },
            { period: 'Weekly', hydrogenKg: Math.round(forecast.result.weekly.hydrogenKg), energyKwh: Math.round(forecast.result.weekly.energyKwh) },
            { period: 'Monthly', hydrogenKg: Math.round(forecast.result.monthly.hydrogenKg), energyKwh: Math.round(forecast.result.monthly.energyKwh) },
            { period: 'Annual', hydrogenKg: Math.round(forecast.result.annual.hydrogenKg), energyKwh: Math.round(forecast.result.annual.energyKwh) },
          ],
        },
        {
          title: 'Hydrogen stations in the dataset',
          columns: [
            { key: 'name', label: 'Station' },
            { key: 'province', label: 'Province' },
            { key: 'status', label: 'Status' },
            { key: 'dailyCapacity', label: 'Daily capacity (kg)', align: 'right' },
            { key: 'pathway', label: 'Pathway' },
          ],
          rows: hydrogenStations.map((station) => ({
            name: station.name,
            province: station.province,
            status: station.status,
            dailyCapacity: station.dailyCapacity,
            pathway: station.hydrogenPathway ?? '—',
          })),
        },
      ],
      charts: [
        {
          kind: 'bar',
          title: 'Projected hydrogen demand by period',
          xKey: 'period',
          unit: 'kg',
          series: [{ key: 'hydrogenKg', label: 'Hydrogen demand', color: '#27AE83' }],
          data: [
            { period: 'Daily', hydrogenKg: Math.round(forecast.result.daily.hydrogenKg) },
            { period: 'Weekly', hydrogenKg: Math.round(forecast.result.weekly.hydrogenKg) },
            { period: 'Monthly', hydrogenKg: Math.round(forecast.result.monthly.hydrogenKg) },
            { period: 'Annual', hydrogenKg: Math.round(forecast.result.annual.hydrogenKg) },
          ],
        },
        {
          kind: 'line',
          title: 'Recorded monthly hydrogen consumption',
          xKey: 'label',
          unit: 'kg',
          series: [{ key: 'hydrogenKg', label: 'Hydrogen', color: '#27AE83' }],
          data: detailed.charts.monthlyTrend,
        },
      ],
      assumptions: [
        { label: 'Adoption rate', value: '30% of the configured fleet' },
        { label: 'Hydrogen consumption', value: `${forecast.input.hydrogenConsumptionKg100km} kg/100 km` },
        { label: 'Trips per week', value: String(forecast.input.tripsPerWeek) },
        { label: 'Distance per leg', value: `${forecast.input.distanceKm} km` },
        { label: 'Working weeks', value: `${forecast.input.workingWeeksPerYear} weeks/year` },
      ],
    };
  }

  private infrastructure(
    base: Omit<ReportPayload, 'summary' | 'highlights' | 'sections' | 'tables' | 'charts' | 'assumptions'>,
    organizationId: string,
    stations: EnergyStation[],
  ): ReportPayload {
    const route = this.db
      .collection('routes')
      .find(
        (item: Route) =>
          item.organizationId === organizationId && item.source === 'demo',
      );
    let feasibility: ReturnType<EnergyStationsService['feasibility']> | null = null;
    if (route) {
      feasibility = this.stations.feasibility(organizationId, {
        routeId: route.id,
        tankKg: 45,
        consumptionKg100km: 7.5,
        reservePct: 10,
        startLevelPct: 100,
        includeProposed: true,
      });
    }
    const hydrogen = stations.filter(
      (station) => station.energyType === 'hydrogen',
    );
    const byStatus: Record<StationStatus, number> = {
      existing: 0,
      confirmed: 0,
      proposed: 0,
      simulated: 0,
    };
    for (const station of hydrogen) byStatus[station.status] += 1;
    return {
      ...base,
      summary: feasibility
        ? `The ${route?.name ?? 'demo corridor'} is ${feasibility.feasibleWithPlanned ? 'feasible only with planned stations' : 'not feasible even with planned stations'} and ${feasibility.feasibleWithOperational ? 'feasible with operational stations' : 'not feasible with operational hydrogen stations today'}. The planned route needs ${feasibility.refuelsRequired} en-route refuel(s) and would consume ${feasibility.totalEnergyRequiredKg.toLocaleString('en-US')} kg of hydrogen.`
        : 'No demo route is available for a corridor readiness assessment.',
      highlights: [
        { label: 'Hydrogen stations', value: String(hydrogen.length) },
        { label: 'Operational hydrogen stations', value: String(byStatus.existing + byStatus.confirmed) },
        { label: 'Proposed stations', value: String(byStatus.proposed) },
        { label: 'Simulated stations', value: String(byStatus.simulated) },
        { label: 'Corridor feasible with operational stations', value: feasibility?.feasibleWithOperational ? 'Yes' : 'No' },
        { label: 'Corridor feasible with planned stations', value: feasibility?.feasibleWithPlanned ? 'Yes' : 'No' },
      ],
      sections: [
        {
          title: 'Readiness assessment',
          body: feasibility?.disclaimer ??
            'No feasibility assessment could be produced for this dataset.',
          bullets: feasibility
            ? [
                `Route distance: ${feasibility.route.distanceKm} km.`,
                `Maximum gap between planned hydrogen stops: ${feasibility.maxGapKm} km.`,
                `Remaining hydrogen at destination: ${feasibility.remainingAtDestinationKg} kg.`,
                feasibility.operationalStops.length === 0
                  ? 'No operational hydrogen refuelling stop exists on the analysed corridor.'
                  : `${feasibility.operationalStops.length} operational stop(s) are available.`,
              ]
            : undefined,
        },
        {
          title: 'Investment implication',
          body: 'Station counts in this report are coverage estimates derived from demand and truck range. They are not engineering designs, site plans, permits or supplier quotations.',
        },
      ],
      tables: [
        {
          title: 'Hydrogen station register',
          columns: [
            { key: 'name', label: 'Station' },
            { key: 'province', label: 'Province' },
            { key: 'status', label: 'Status' },
            { key: 'pathway', label: 'Pathway' },
            { key: 'storageCapacity', label: 'Storage (kg)', align: 'right' },
            { key: 'dailyCapacity', label: 'Daily capacity (kg)', align: 'right' },
            { key: 'priceAoaPerUnit', label: 'Price (AOA/kg)', align: 'right' },
          ],
          rows: hydrogen.map((station) => ({
            name: station.name,
            province: station.province,
            status: station.status,
            pathway: station.hydrogenPathway ?? '—',
            storageCapacity: station.storageCapacity,
            dailyCapacity: station.dailyCapacity,
            priceAoaPerUnit: station.priceAoaPerUnit,
          })),
        },
        {
          title: 'Planned refuelling stops',
          columns: [
            { key: 'name', label: 'Stop' },
            { key: 'km', label: 'Route km', align: 'right' },
            { key: 'status', label: 'Status' },
            { key: 'distanceFromRouteKm', label: 'Offset from route (km)', align: 'right' },
          ],
          rows: feasibility?.plannedStops ?? [],
        },
      ],
      charts: [
        {
          kind: 'pie',
          title: 'Hydrogen station status',
          xKey: 'status',
          series: [{ key: 'count', label: 'Stations' }],
          data: Object.entries(byStatus).map(([status, count]) => ({
            status,
            count,
          })),
        },
        {
          kind: 'bar',
          title: 'Daily capacity by station',
          xKey: 'name',
          unit: 'kg/day',
          series: [{ key: 'dailyCapacity', label: 'Daily capacity', color: '#20A6A1' }],
          data: hydrogen.map((station) => ({
            name: station.name,
            dailyCapacity: station.dailyCapacity,
          })),
        },
      ],
      assumptions: [
        { label: 'Hydrogen truck tank', value: '45 kg' },
        { label: 'Hydrogen consumption', value: '7.5 kg/100 km' },
        { label: 'Reserve', value: '10% of tank capacity' },
        { label: 'Station service radius', value: '15 km from route geometry' },
      ],
    };
  }

  private financial(
    base: Omit<ReportPayload, 'summary' | 'highlights' | 'sections' | 'tables' | 'charts' | 'assumptions'>,
    detailed: ReturnType<AnalyticsService['detailed']>,
    vehicles: Vehicle[],
  ): ReportPayload {
    const financial = detailed.financial;
    return {
      ...base,
      summary: `Operating cost was ${financial.operatingCostAoa.toLocaleString('en-US')} AOA against revenue of ${financial.revenueAoa.toLocaleString('en-US')} AOA, producing a margin of ${financial.marginAoa.toLocaleString('en-US')} AOA (${financial.marginPct}%).`,
      highlights: [
        { label: 'Operating cost', value: `${financial.operatingCostAoa.toLocaleString('en-US')} AOA` },
        { label: 'Revenue', value: `${financial.revenueAoa.toLocaleString('en-US')} AOA` },
        { label: 'Margin', value: `${financial.marginAoa.toLocaleString('en-US')} AOA` },
        { label: 'Margin', value: `${financial.marginPct}%` },
        { label: 'Cost per km', value: `${financial.costPerKm.toLocaleString('en-US')} AOA/km` },
        { label: 'Cost per tonne-km', value: `${financial.costPerTonneKm} AOA/t-km` },
      ],
      sections: [
        {
          title: 'Cost structure',
          body: 'Operating cost includes energy, driver time, maintenance, route expenses and loading. It excludes corporate overhead, financing, insurance and taxes.',
          bullets: [
            `Energy cost: ${financial.energyCostAoa.toLocaleString('en-US')} AOA.`,
            `Maintenance cost: ${financial.maintenanceCostAoa.toLocaleString('en-US')} AOA.`,
            `Cost per trip: ${financial.costPerTripAoa.toLocaleString('en-US')} AOA.`,
          ],
        },
        {
          title: 'Hydrogen sensitivity',
          body: `At the configured assumptions, diesel costs ${financial.dieselCostPer100Km.toLocaleString('en-US')} AOA/100 km and hydrogen costs ${financial.hydrogenCostPer100Km.toLocaleString('en-US')} AOA/100 km. This gap is the main financial barrier to adoption.`,
        },
      ],
      tables: [
        {
          title: 'Cost by vehicle',
          columns: [
            { key: 'code', label: 'Vehicle' },
            { key: 'energySource', label: 'Energy' },
            { key: 'trips', label: 'Trips', align: 'right' },
            { key: 'distanceKm', label: 'Distance (km)', align: 'right' },
            { key: 'costAoa', label: 'Operating cost (AOA)', align: 'right' },
          ],
          rows: detailed.charts.byVehicle,
        },
        {
          title: 'Cost by route',
          columns: [
            { key: 'name', label: 'Route' },
            { key: 'trips', label: 'Trips', align: 'right' },
            { key: 'distanceKm', label: 'Distance (km)', align: 'right' },
            { key: 'costAoa', label: 'Operating cost (AOA)', align: 'right' },
          ],
          rows: detailed.charts.byRoute,
        },
      ],
      charts: [
        {
          kind: 'line',
          title: 'Monthly operating cost',
          xKey: 'label',
          unit: 'AOA',
          series: [{ key: 'costAoa', label: 'Operating cost', color: '#102A36' }],
          data: detailed.charts.monthlyTrend,
        },
        {
          kind: 'bar',
          title: 'Cost by cargo category',
          xKey: 'name',
          unit: 'AOA',
          series: [{ key: 'costAoa', label: 'Operating cost', color: '#20A6A1' }],
          data: detailed.charts.byCargo,
        },
      ],
      assumptions: [
        { label: 'Active vehicles in analysis', value: String(vehicles.length) },
        { label: 'Diesel price', value: `${financial.dieselCostPer100Km} AOA/100 km at 34.7 L/100 km` },
        { label: 'Hydrogen price', value: `${financial.hydrogenCostPer100Km} AOA/100 km at 8 kg/100 km` },
        { label: 'Currency', value: 'Angolan kwanza (AOA), nominal' },
      ],
    };
  }

  private environmental(
    base: Omit<ReportPayload, 'summary' | 'highlights' | 'sections' | 'tables' | 'charts' | 'assumptions'>,
    detailed: ReturnType<AnalyticsService['detailed']>,
  ): ReportPayload {
    const environmental = detailed.environmental;
    return {
      ...base,
      summary: `The fleet emitted ${environmental.co2TtwKg.toLocaleString('en-US')} kg CO₂ tank-to-wheel and ${environmental.co2WtwKg.toLocaleString('en-US')} kg CO₂e well-to-wheel. Avoided diesel-baseline emissions were ${environmental.avoidedTtwKg.toLocaleString('en-US')} kg TTW and ${environmental.avoidedWtwKg.toLocaleString('en-US')} kg WTW.`,
      highlights: [
        { label: 'TTW emissions', value: `${environmental.co2TtwKg.toLocaleString('en-US')} kg CO₂` },
        { label: 'WTW emissions', value: `${environmental.co2WtwKg.toLocaleString('en-US')} kg CO₂e` },
        { label: 'Avoided TTW vs diesel baseline', value: `${environmental.avoidedTtwKg.toLocaleString('en-US')} kg` },
        { label: 'Avoided WTW vs diesel baseline', value: `${environmental.avoidedWtwKg.toLocaleString('en-US')} kg` },
        { label: 'Carbon intensity', value: `${environmental.intensityKgPerTonneKm} kg CO₂/t-km` },
        { label: 'Hydrogen pathway', value: environmental.hydrogenPathway },
      ],
      sections: [
        {
          title: 'Boundary definitions',
          body: environmental.note,
          bullets: [
            'TTW covers fuel combustion in the vehicle only.',
            'WTW adds upstream production, processing and delivery of the fuel.',
            'Hydrogen fuel cells have zero TTW CO₂, but the WTW value is pathway-dependent.',
          ],
        },
        {
          title: 'Baseline',
          body: 'Avoided emissions compare actual fleet emissions with a 34.7 L/100 km diesel reference applied to the same distance. The reference is a planning benchmark, not a measured counterfactual.',
        },
      ],
      tables: [
        {
          title: 'Emissions by vehicle',
          columns: [
            { key: 'code', label: 'Vehicle' },
            { key: 'energySource', label: 'Energy' },
            { key: 'distanceKm', label: 'Distance (km)', align: 'right' },
            { key: 'co2TtwKg', label: 'CO₂ TTW (kg)', align: 'right' },
            { key: 'hydrogenKg', label: 'Hydrogen (kg)', align: 'right' },
          ],
          rows: detailed.charts.byVehicle,
        },
        {
          title: 'Emissions by region',
          columns: [
            { key: 'name', label: 'Province' },
            { key: 'trips', label: 'Trips', align: 'right' },
            { key: 'distanceKm', label: 'Distance (km)', align: 'right' },
            { key: 'co2TtwKg', label: 'CO₂ TTW (kg)', align: 'right' },
          ],
          rows: detailed.charts.byRegion,
        },
      ],
      charts: [
        {
          kind: 'line',
          title: 'Monthly tank-to-wheel emissions',
          xKey: 'label',
          unit: 'kg CO₂',
          series: [{ key: 'co2TtwKg', label: 'CO₂ TTW', color: '#D97706' }],
          data: detailed.charts.monthlyTrend,
        },
        {
          kind: 'bar',
          title: 'Emissions by route',
          xKey: 'name',
          unit: 'kg CO₂',
          series: [{ key: 'co2TtwKg', label: 'CO₂ TTW', color: '#102A36' }],
          data: detailed.charts.byRoute,
        },
      ],
      assumptions: [
        { label: 'Diesel TTW factor', value: '2.68 kg CO₂/L' },
        { label: 'Diesel WTW factor', value: '3.24 kg CO₂e/L' },
        { label: 'Green hydrogen WTW factor', value: '2.4 kg CO₂e/kg' },
        { label: 'Diesel reference', value: '34.7 L/100 km' },
      ],
    };
  }

  generate(
    organizationId: string,
    userId: string,
    dto: {
      type?: string;
      from?: string;
      to?: string;
      title?: string;
      save?: boolean;
    },
  ) {
    const type = (dto.type ?? 'fleet_performance') as ReportType;
    if (!REPORT_TYPES.includes(type)) {
      throw new BadRequestException(
        `Unknown report type. Use one of: ${REPORT_TYPES.join(', ')}`,
      );
    }
    const range = this.resolveRange(dto.from, dto.to);
    const payload = this.buildPayload(
      organizationId,
      type,
      range,
      dto.title,
      userId,
    );
    let saved: Report | null = null;
    if (dto.save !== false) {
      saved = {
        id: newId('rpt'),
        organizationId,
        type,
        title: payload.title,
        periodStart: payload.periodStart,
        periodEnd: payload.periodEnd,
        generatedBy: userId,
        createdAt: payload.generatedAt,
        summary: payload.summary,
      };
      this.db.insert('reports', saved);
      this.db.audit(
        { id: userId, email: '', role: 'administrator', organizationId, fullName: '' },
        'generate',
        'report',
        saved.id,
      );
    }
    return { ...payload, id: saved?.id, saved: saved !== null };
  }

  list(organizationId: string, query: { type?: string; search?: string } = {}) {
    const search = query.search?.toLowerCase().trim();
    return this.db
      .collection('reports')
      .filter((report) => report.organizationId === organizationId)
      .filter((report) => (query.type ? report.type === query.type : true))
      .filter((report) =>
        search
          ? `${report.title} ${report.summary} ${report.type}`
              .toLowerCase()
              .includes(search)
          : true,
      )
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
  }

  detail(organizationId: string, id: string) {
    const report = this.db.findById<Report>('reports', id);
    if (!report || report.organizationId !== organizationId) {
      throw new NotFoundException('Report not found');
    }
    const payload = this.buildPayload(
      organizationId,
      report.type as ReportType,
      this.resolveRange(report.periodStart, report.periodEnd),
      report.title,
      report.generatedBy,
    );
    return { ...payload, id: report.id, saved: true };
  }

  remove(organizationId: string, id: string) {
    const report = this.db.findById<Report>('reports', id);
    if (!report || report.organizationId !== organizationId) {
      throw new NotFoundException('Report not found');
    }
    this.db.remove('reports', id);
    return { message: 'Report removed from history' };
  }

  exportCsv(organizationId: string, id: string) {
    const report = this.detail(organizationId, id);
    const lines: string[] = [];
    lines.push(`"${report.title.replace(/"/g, '""')}"`);
    lines.push(`"Period","${report.range.label}"`);
    lines.push(`"Generated","${report.generatedAt}"`);
    lines.push('');
    lines.push('"Summary"');
    lines.push(`"${report.summary.replace(/"/g, '""')}"`);
    lines.push('');
    lines.push('"Highlights"');
    lines.push('"Metric","Value"');
    for (const highlight of report.highlights) {
      lines.push(
        `"${highlight.label.replace(/"/g, '""')}","${highlight.value.replace(/"/g, '""')}"`,
      );
    }
    for (const table of report.tables) {
      lines.push('');
      lines.push(`"${table.title.replace(/"/g, '""')}"`);
      lines.push(table.columns.map((column) => `"${column.label}"`).join(','));
      for (const row of table.rows) {
        lines.push(
          table.columns
            .map((column) => {
              const value = row[column.key];
              return `"${String(value ?? '').replace(/"/g, '""')}"`;
            })
            .join(','),
        );
      }
    }
    lines.push('');
    lines.push('"Assumptions"');
    lines.push('"Item","Value"');
    for (const assumption of report.assumptions) {
      lines.push(
        `"${assumption.label.replace(/"/g, '""')}","${assumption.value.replace(/"/g, '""')}"`,
      );
    }
    lines.push('');
    lines.push('"Sources"');
    for (const source of report.sources) {
      lines.push(`"${source.replace(/"/g, '""')}"`);
    }
    return {
      filename: `${report.type}-${report.periodStart.slice(0, 10)}.csv`,
      csv: lines.join('\n'),
    };
  }
}
