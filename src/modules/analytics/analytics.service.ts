import { Injectable } from '@nestjs/common';
import {
  Driver,
  EnergyPrice,
  EnergyStation,
  Location,
  MaintenanceRecord,
  Route,
  Trip,
  Vehicle,
} from '../../common/types';
import { round } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';
import {
  EnergyForecastInput,
  FleetComparisonInput,
  TransitionInput,
  calculateEnergyForecast,
  calculateFleetComparison,
  calculateTransitionPlan,
} from '../simulations/fleet.engine';

export interface AnalyticsQuery {
  period?: string;
  from?: string;
  to?: string;
  vehicleId?: string;
  energyType?: string;
  cargo?: string;
  region?: string;
}

interface Range {
  from: Date;
  to: Date;
  previousFrom: Date;
  previousTo: Date;
  days: number;
  label: string;
}

const EMPTY_AGG = {
  trips: 0,
  distanceKm: 0,
  cargoT: 0,
  dieselL: 0,
  hydrogenKg: 0,
  energyCostAoa: 0,
  operatingCostAoa: 0,
  revenueAoa: 0,
  co2TtwKg: 0,
  co2WtwKg: 0,
  onTime: 0,
  tonneKm: 0,
  emptyReturn: 0,
};

@Injectable()
export class AnalyticsService {
  constructor(private readonly db: DatabaseService) {}

  private resolveRange(query: AnalyticsQuery): Range {
    const now = new Date();
    const period = query.period ?? '30d';
    let from: Date;
    let to: Date;
    if (period === 'custom' && query.from) {
      from = new Date(query.from);
      if (Number.isNaN(from.getTime())) from = new Date(now.getTime() - 30 * 86400_000);
      if (query.to) {
        to = new Date(query.to);
        if (Number.isNaN(to.getTime())) to = now;
        if (query.to.length === 10) to.setHours(23, 59, 59, 999);
      } else {
        to = now;
      }
    } else {
      const days =
        period === 'today'
          ? 1
          : period === '90d'
            ? 90
            : period === '7d'
              ? 7
              : 30;
      to = now;
      from = new Date(now);
      from.setDate(from.getDate() - (days - 1));
      from.setHours(0, 0, 0, 0);
    }
    const duration = Math.max(86400_000, to.getTime() - from.getTime());
    const previousTo = new Date(from.getTime() - 1);
    const previousFrom = new Date(previousTo.getTime() - duration);
    const days = Math.max(1, Math.ceil(duration / 86400_000));
    return {
      from,
      to,
      previousFrom,
      previousTo,
      days,
      label:
        period === 'custom'
          ? `${from.toLocaleDateString('en-GB')} – ${to.toLocaleDateString('en-GB')}`
          : period === 'today'
            ? 'Today'
            : `Last ${days} days`,
    };
  }

  private vehicles(organizationId: string): Vehicle[] {
    return this.db
      .collection('vehicles')
      .filter((vehicle) => vehicle.organizationId === organizationId);
  }

  private location(id: string): Location | undefined {
    return this.db.findById<Location>('locations', id);
  }

  private routeFor(trip: Trip): Route | undefined {
    return trip.routeId
      ? this.db.findById<Route>('routes', trip.routeId)
      : undefined;
  }

  private vehicleFor(trip: Trip): Vehicle | undefined {
    return this.db.findById<Vehicle>('vehicles', trip.vehicleId);
  }

  private aggregate(trips: Trip[]) {
    const result = { ...EMPTY_AGG };
    for (const trip of trips) {
      const legs = trip.returnJourney ? 2 : 1;
      result.trips += 1;
      result.distanceKm += trip.distanceKm * legs;
      result.cargoT += trip.cargoWeightT * legs;
      result.dieselL += trip.dieselL;
      result.hydrogenKg += trip.hydrogenKg;
      result.energyCostAoa += trip.energyCostAoa;
      result.operatingCostAoa += trip.operatingCostAoa;
      result.revenueAoa += trip.revenueAoa;
      result.co2TtwKg += trip.co2TtwKg;
      result.co2WtwKg += trip.co2WtwKg;
      if (trip.onTime) result.onTime += 1;
      if (trip.emptyReturn) result.emptyReturn += 1;
      result.tonneKm += trip.cargoWeightT * trip.distanceKm * legs;
    }
    return result;
  }

  private completions(organizationId: string, from: Date, to: Date): Trip[] {
    return this.db
      .collection('trips')
      .filter(
        (trip) =>
          trip.organizationId === organizationId &&
          trip.status === 'completed' &&
          new Date(trip.plannedDeparture).getTime() >= from.getTime() &&
          new Date(trip.plannedDeparture).getTime() <= to.getTime(),
      );
  }

  private delta(current: number, previous: number): number | null {
    if (previous === 0) return current > 0 ? 100 : null;
    return round(((current - previous) / previous) * 100, 1);
  }

  private price(organizationId: string, type: 'diesel' | 'hydrogen'): number {
    const record = this.db
      .collection('energyPrices')
      .find(
        (price: EnergyPrice) =>
          price.organizationId === organizationId &&
          price.energyType === type,
      );
    return record?.priceAoaPerUnit ?? (type === 'diesel' ? 265 : 6500);
  }

  dashboard(organizationId: string, query: AnalyticsQuery) {
    const range = this.resolveRange(query);
    const currentTrips = this.completions(organizationId, range.from, range.to);
    const previousTrips = this.completions(
      organizationId,
      range.previousFrom,
      range.previousTo,
    );
    const current = this.aggregate(currentTrips);
    const previous = this.aggregate(previousTrips);
    const vehicles = this.vehicles(organizationId);
    const activeVehicles = vehicles.filter((v) => v.status !== 'archived');
    const fleet = {
      total: activeVehicles.length,
      active: activeVehicles.filter((v) => ['active', 'in_transit'].includes(v.status)).length,
      onRoad: activeVehicles.filter((v) => v.status === 'in_transit').length,
      idle: activeVehicles.filter((v) => v.status === 'idle').length,
      maintenance: activeVehicles.filter((v) => v.status === 'maintenance').length,
      hydrogen: activeVehicles.filter((v) => v.energySource === 'hydrogen').length,
      diesel: activeVehicles.filter((v) => v.energySource === 'diesel').length,
      hybrid: activeVehicles.filter((v) => v.energySource === 'hybrid').length,
      available: activeVehicles.filter((v) => v.status === 'active').length,
      availabilityPct:
        activeVehicles.length > 0
          ? round(
              (activeVehicles.filter((v) => v.status !== 'maintenance').length /
                activeVehicles.length) *
                100,
              1,
            )
          : 0,
      utilisationPct:
        activeVehicles.length > 0
          ? round(
              (new Set(currentTrips.map((t) => t.vehicleId)).size /
                activeVehicles.length) *
                100,
              1,
            )
          : 0,
    };

    // Baseline diesel emissions for avoided-emissions calculation.
    const baselineTtw = (current.distanceKm * 34.7 * 2.68) / 100;
    const avoidedTtw = Math.max(0, baselineTtw - current.co2TtwKg);

    // Build day/week series with empty buckets included.
    const bucketDays = range.days <= 14 ? 1 : 7;
    const buckets: {
      key: string;
      label: string;
      from: number;
      to: number;
      distanceKm: number;
      dieselL: number;
      hydrogenKg: number;
      co2TtwKg: number;
      costAoa: number;
      trips: number;
    }[] = [];
    const cursor = new Date(range.from);
    cursor.setHours(0, 0, 0, 0);
    while (cursor.getTime() <= range.to.getTime()) {
      const start = new Date(cursor);
      const end = new Date(cursor);
      end.setDate(end.getDate() + bucketDays - 1);
      end.setHours(23, 59, 59, 999);
      buckets.push({
        key: start.toISOString(),
        label:
          bucketDays === 1
            ? start.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
            : `${start.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}`,
        from: start.getTime(),
        to: end.getTime(),
        distanceKm: 0,
        dieselL: 0,
        hydrogenKg: 0,
        co2TtwKg: 0,
        costAoa: 0,
        trips: 0,
      });
      cursor.setDate(cursor.getDate() + bucketDays);
    }
    for (const trip of currentTrips) {
      const time = new Date(trip.plannedDeparture).getTime();
      const bucket = buckets.find((b) => time >= b.from && time <= b.to);
      if (!bucket) continue;
      bucket.distanceKm += trip.distanceKm * (trip.returnJourney ? 2 : 1);
      bucket.dieselL += trip.dieselL;
      bucket.hydrogenKg += trip.hydrogenKg;
      bucket.co2TtwKg += trip.co2TtwKg;
      bucket.costAoa += trip.operatingCostAoa;
      bucket.trips += 1;
    }

    const provinceMap = new Map<
      string,
      { province: string; total: number; diesel: number; hydrogen: number; hybrid: number }
    >();
    for (const vehicle of activeVehicles) {
      const location = this.location(vehicle.locationId);
      const province = location?.province ?? 'Unassigned';
      const entry =
        provinceMap.get(province) ??
        { province, total: 0, diesel: 0, hydrogen: 0, hybrid: 0 };
      entry.total += 1;
      entry[vehicle.energySource] += 1;
      provinceMap.set(province, entry);
    }

    const routeMap = new Map<
      string,
      { name: string; trips: number; distanceKm: number; costAoa: number; co2TtwKg: number; hydrogenKg: number }
    >();
    for (const trip of currentTrips) {
      const route = this.routeFor(trip);
      const name =
        route?.name ??
        `${this.location(trip.originId)?.name ?? 'Origin'} → ${this.location(trip.destinationId)?.name ?? 'Destination'}`;
      const entry =
        routeMap.get(name) ??
        { name, trips: 0, distanceKm: 0, costAoa: 0, co2TtwKg: 0, hydrogenKg: 0 };
      entry.trips += 1;
      entry.distanceKm += trip.distanceKm * (trip.returnJourney ? 2 : 1);
      entry.costAoa += trip.operatingCostAoa;
      entry.co2TtwKg += trip.co2TtwKg;
      entry.hydrogenKg += trip.hydrogenKg;
      routeMap.set(name, entry);
    }

    const notifications = this.db
      .collection('notifications')
      .filter((n) => n.organizationId === organizationId && !n.read)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const maintenance = this.db
      .collection('maintenance')
      .filter((record) => record.organizationId === organizationId);
    const now = Date.now();
    const upcomingMaintenance = maintenance
      .filter(
        (record: MaintenanceRecord) =>
          record.status === 'scheduled' &&
          new Date(record.scheduledDate).getTime() >= now &&
          new Date(record.scheduledDate).getTime() <= now + 21 * 86400_000,
      )
      .sort(
        (a, b) =>
          new Date(a.scheduledDate).getTime() -
          new Date(b.scheduledDate).getTime(),
      )
      .slice(0, 5)
      .map((record) => ({
        ...record,
        vehicleCode: this.db.findById<Vehicle>('vehicles', record.vehicleId)?.code,
      }));
    const overdueMaintenance = maintenance.filter(
      (record) =>
        record.status === 'overdue' ||
        (record.status === 'scheduled' &&
          new Date(record.scheduledDate).getTime() < now),
    ).length;

    const stations = this.db
      .collection('stations')
      .filter((station) => station.organizationId === organizationId);
    const hydrogenStations = stations.filter((s) => s.energyType === 'hydrogen');
    const existingHydrogen = hydrogenStations.filter((s) =>
      ['existing', 'confirmed'].includes(s.status),
    );
    const dieselPrice = this.price(organizationId, 'diesel');
    const hydrogenPrice = this.price(organizationId, 'hydrogen');

    const recentTrips = this.db
      .collection('trips')
      .filter((trip) => trip.organizationId === organizationId)
      .sort(
        (a, b) =>
          new Date(b.plannedDeparture).getTime() -
          new Date(a.plannedDeparture).getTime(),
      )
      .slice(0, 6)
      .map((trip) => ({
        ...trip,
        originName: this.location(trip.originId)?.name,
        destinationName: this.location(trip.destinationId)?.name,
        vehicleCode: this.vehicleFor(trip)?.code,
        driverName: this.db.findById<Driver>('drivers', trip.driverId)?.fullName,
      }));

    const costPer100Km = {
      dieselLitres: 34.7,
      hydrogenKg: 8,
      dieselAoa: round(34.7 * dieselPrice, 0),
      hydrogenAoa: round(8 * hydrogenPrice, 0),
      dieselPrice,
      hydrogenPrice,
      note: 'Representative 30 t heavy-duty consumption. Prices are synthetic organisational assumptions.',
    };

    return {
      range: {
        from: range.from.toISOString(),
        to: range.to.toISOString(),
        label: range.label,
        days: range.days,
        period: query.period ?? '30d',
      },
      fleet,
      kpis: {
        trips: current.trips,
        tripsDeltaPct: this.delta(current.trips, previous.trips),
        distanceKm: round(current.distanceKm, 0),
        distanceDeltaPct: this.delta(current.distanceKm, previous.distanceKm),
        cargoT: round(current.cargoT, 1),
        cargoDeltaPct: this.delta(current.cargoT, previous.cargoT),
        dieselL: round(current.dieselL, 0),
        hydrogenKg: round(current.hydrogenKg, 1),
        operatingCostAoa: round(current.operatingCostAoa, 0),
        operatingCostDeltaPct: this.delta(current.operatingCostAoa, previous.operatingCostAoa),
        energyCostAoa: round(current.energyCostAoa, 0),
        revenueAoa: round(current.revenueAoa, 0),
        marginAoa: round(current.revenueAoa - current.operatingCostAoa, 0),
        co2TtwKg: round(current.co2TtwKg, 0),
        co2DeltaPct: this.delta(current.co2TtwKg, previous.co2TtwKg),
        avoidedTtwKg: round(avoidedTtw, 0),
        onTimePct:
          current.trips > 0 ? round((current.onTime / current.trips) * 100, 1) : 0,
        emptyReturnPct:
          current.trips > 0
            ? round((current.emptyReturn / current.trips) * 100, 1)
            : 0,
        tonneKm: round(current.tonneKm, 0),
      },
      series: buckets.map((bucket) => ({
        label: bucket.label,
        distanceKm: round(bucket.distanceKm, 0),
        dieselL: round(bucket.dieselL, 0),
        hydrogenKg: round(bucket.hydrogenKg, 1),
        co2TtwKg: round(bucket.co2TtwKg, 0),
        costAoa: round(bucket.costAoa, 0),
        trips: bucket.trips,
      })),
      fleetByProvince: [...provinceMap.values()].sort((a, b) => b.total - a.total),
      topRoutes: [...routeMap.values()]
        .sort((a, b) => b.trips - a.trips)
        .slice(0, 6),
      recentTrips,
      alerts: notifications.slice(0, 5),
      upcomingMaintenance,
      overdueMaintenance,
      stations: {
        total: stations.length,
        dieselExisting: stations.filter(
          (s) => s.energyType === 'diesel' && ['existing', 'confirmed'].includes(s.status),
        ).length,
        hydrogenConfirmed: existingHydrogen.length,
        hydrogenProposed: hydrogenStations.filter((s) => s.status === 'proposed').length,
        hydrogenSimulated: hydrogenStations.filter((s) => s.status === 'simulated').length,
        hydrogenCapacityKg: round(
          hydrogenStations.reduce((sum, s) => sum + s.dailyCapacity, 0),
          0,
        ),
      },
      costPer100Km,
      notes: [
        'All figures are calculated from synthetic demonstration trip data.',
        'Avoided emissions compare actual tank-to-wheel CO₂ with a 34.7 L/100 km diesel reference.',
        'Proposed and simulated hydrogen stations are planning assumptions, not operational infrastructure.',
      ],
    };
  }

  detailed(organizationId: string, query: AnalyticsQuery) {
    const range = this.resolveRange(query);
    const vehicles = this.vehicles(organizationId);
    const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));
    let trips = this.completions(organizationId, range.from, range.to);

    if (query.vehicleId) trips = trips.filter((t) => t.vehicleId === query.vehicleId);
    if (query.cargo) trips = trips.filter((t) => t.cargoCategory === query.cargo);
    if (query.energyType) {
      trips = trips.filter(
        (t) => vehicleMap.get(t.vehicleId)?.energySource === query.energyType,
      );
    }
    if (query.region) {
      trips = trips.filter(
        (t) => this.location(t.originId)?.province === query.region,
      );
    }

    const agg = this.aggregate(trips);
    const maintenance = this.db
      .collection('maintenance')
      .filter(
        (record: MaintenanceRecord) =>
          record.organizationId === organizationId &&
          new Date(record.scheduledDate).getTime() >= range.from.getTime() &&
          new Date(record.scheduledDate).getTime() <= range.to.getTime(),
      );
    const maintenanceCost = maintenance.reduce((sum, r) => sum + r.costAoa, 0);
    const downtimeHours = maintenance.reduce((sum, r) => sum + r.downtimeHours, 0);
    const activeFleet = vehicles.filter((v) => v.status !== 'archived');
    const utilisationPct =
      activeFleet.length > 0
        ? (new Set(trips.map((t) => t.vehicleId)).size / activeFleet.length) * 100
        : 0;
    const availabilityPct =
      activeFleet.length > 0
        ? (activeFleet.filter((v) => v.status !== 'maintenance').length /
            activeFleet.length) *
          100
        : 0;
    const avgLoadFactor =
      trips.length > 0
        ? trips.reduce(
            (sum, t) =>
              sum +
              t.cargoWeightT /
                Math.max(vehicleMap.get(t.vehicleId)?.maxPayloadT ?? 1, 1),
            0,
          ) /
          trips.length
        : 0;
    const baselineTtw = (agg.distanceKm * 34.7 * 2.68) / 100;

    const vehicleBreakdown = new Map<
      string,
      {
        id: string;
        code: string;
        name: string;
        energySource: string;
        trips: number;
        distanceKm: number;
        dieselL: number;
        hydrogenKg: number;
        co2TtwKg: number;
        costAoa: number;
      }
    >();
    const routeBreakdown = new Map<
      string,
      {
        name: string;
        trips: number;
        distanceKm: number;
        dieselL: number;
        hydrogenKg: number;
        co2TtwKg: number;
        costAoa: number;
      }
    >();
    const cargoBreakdown = new Map<
      string,
      { name: string; trips: number; tonnes: number; costAoa: number; co2TtwKg: number }
    >();
    const regionBreakdown = new Map<
      string,
      { name: string; trips: number; distanceKm: number; costAoa: number; co2TtwKg: number }
    >();

    for (const trip of trips) {
      const legs = trip.returnJourney ? 2 : 1;
      const distance = trip.distanceKm * legs;
      const vehicle = vehicleMap.get(trip.vehicleId);
      const vEntry =
        vehicleBreakdown.get(trip.vehicleId) ??
        {
          id: trip.vehicleId,
          code: vehicle?.code ?? trip.vehicleId,
          name: vehicle ? `${vehicle.manufacturer} ${vehicle.model}` : 'Unknown vehicle',
          energySource: vehicle?.energySource ?? 'diesel',
          trips: 0,
          distanceKm: 0,
          dieselL: 0,
          hydrogenKg: 0,
          co2TtwKg: 0,
          costAoa: 0,
        };
      vEntry.trips += 1;
      vEntry.distanceKm += distance;
      vEntry.dieselL += trip.dieselL;
      vEntry.hydrogenKg += trip.hydrogenKg;
      vEntry.co2TtwKg += trip.co2TtwKg;
      vEntry.costAoa += trip.operatingCostAoa;
      vehicleBreakdown.set(trip.vehicleId, vEntry);

      const routeName =
        this.routeFor(trip)?.name ??
        `${this.location(trip.originId)?.name ?? 'Origin'} → ${this.location(trip.destinationId)?.name ?? 'Destination'}`;
      const rEntry =
        routeBreakdown.get(routeName) ??
        { name: routeName, trips: 0, distanceKm: 0, dieselL: 0, hydrogenKg: 0, co2TtwKg: 0, costAoa: 0 };
      rEntry.trips += 1;
      rEntry.distanceKm += distance;
      rEntry.dieselL += trip.dieselL;
      rEntry.hydrogenKg += trip.hydrogenKg;
      rEntry.co2TtwKg += trip.co2TtwKg;
      rEntry.costAoa += trip.operatingCostAoa;
      routeBreakdown.set(routeName, rEntry);

      const cEntry =
        cargoBreakdown.get(trip.cargoCategory) ??
        { name: trip.cargoCategory, trips: 0, tonnes: 0, costAoa: 0, co2TtwKg: 0 };
      cEntry.trips += 1;
      cEntry.tonnes += trip.cargoWeightT * legs;
      cEntry.costAoa += trip.operatingCostAoa;
      cEntry.co2TtwKg += trip.co2TtwKg;
      cargoBreakdown.set(trip.cargoCategory, cEntry);

      const region = this.location(trip.originId)?.province ?? 'Unknown';
      const gEntry =
        regionBreakdown.get(region) ??
        { name: region, trips: 0, distanceKm: 0, costAoa: 0, co2TtwKg: 0 };
      gEntry.trips += 1;
      gEntry.distanceKm += distance;
      gEntry.costAoa += trip.operatingCostAoa;
      gEntry.co2TtwKg += trip.co2TtwKg;
      regionBreakdown.set(region, gEntry);
    }

    const monthlyTrend: {
      label: string;
      dieselL: number;
      hydrogenKg: number;
      co2TtwKg: number;
      costAoa: number;
      distanceKm: number;
    }[] = [];
    for (let i = 5; i >= 0; i--) {
      const date = new Date();
      date.setDate(1);
      date.setMonth(date.getMonth() - i);
      date.setHours(0, 0, 0, 0);
      const next = new Date(date);
      next.setMonth(next.getMonth() + 1);
      const monthTrips = this.db
        .collection('trips')
        .filter(
          (trip) =>
            trip.organizationId === organizationId &&
            trip.status === 'completed' &&
            new Date(trip.plannedDeparture).getTime() >= date.getTime() &&
            new Date(trip.plannedDeparture).getTime() < next.getTime() &&
            (!query.vehicleId || trip.vehicleId === query.vehicleId) &&
            (!query.energyType ||
              vehicleMap.get(trip.vehicleId)?.energySource === query.energyType),
        );
      monthlyTrend.push({
        label: date.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }),
        dieselL: round(monthTrips.reduce((s, t) => s + t.dieselL, 0), 0),
        hydrogenKg: round(monthTrips.reduce((s, t) => s + t.hydrogenKg, 0), 1),
        co2TtwKg: round(monthTrips.reduce((s, t) => s + t.co2TtwKg, 0), 0),
        costAoa: round(monthTrips.reduce((s, t) => s + t.operatingCostAoa, 0), 0),
        distanceKm: round(
          monthTrips.reduce(
            (s, t) => s + t.distanceKm * (t.returnJourney ? 2 : 1),
            0,
          ),
          0,
        ),
      });
    }

    const dieselPrice = this.price(organizationId, 'diesel');
    const hydrogenPrice = this.price(organizationId, 'hydrogen');
    const hydrogenAnnualForecast =
      range.days > 0 ? (agg.hydrogenKg / range.days) * 365 : 0;
    const cargoOptions = [
      ...new Set(
        this.db
          .collection('trips')
          .filter((t) => t.organizationId === organizationId)
          .map((t) => t.cargoCategory),
      ),
    ];

    return {
      range: {
        from: range.from.toISOString(),
        to: range.to.toISOString(),
        label: range.label,
        days: range.days,
        period: query.period ?? '30d',
      },
      filters: { ...query, cargoOptions },
      operational: {
        trips: agg.trips,
        averageTripDistanceKm: agg.trips > 0 ? round(agg.distanceKm / agg.trips, 1) : 0,
        totalDistanceKm: round(agg.distanceKm, 0),
        cargoT: round(agg.cargoT, 1),
        tonneKm: round(agg.tonneKm, 0),
        utilisationPct: round(utilisationPct, 1),
        availabilityPct: round(availabilityPct, 1),
        emptyRunningPct:
          agg.trips > 0 ? round((agg.emptyReturn / agg.trips) * 100, 1) : 0,
        onTimePct:
          agg.trips > 0 ? round((agg.onTime / agg.trips) * 100, 1) : 0,
        downtimeHours: round(downtimeHours, 0),
        averageLoadFactorPct: round(avgLoadFactor * 100, 1),
      },
      energy: {
        dieselL: round(agg.dieselL, 0),
        hydrogenKg: round(agg.hydrogenKg, 1),
        totalEnergyKwh: round(agg.dieselL * 9.96 + agg.hydrogenKg * 33.33, 0),
        dieselEfficiencyL100km:
          agg.distanceKm > 0 ? round((agg.dieselL / agg.distanceKm) * 100, 1) : 0,
        hydrogenEfficiencyKg100km:
          agg.distanceKm > 0 ? round((agg.hydrogenKg / agg.distanceKm) * 100, 2) : 0,
        energyExpenditureAoa: round(agg.energyCostAoa, 0),
        hydrogenAnnualDemandKg: round(hydrogenAnnualForecast, 0),
        hydrogenDemandNote:
          'Rule-based annualisation of hydrogen consumed in the selected period. Not a machine-learning forecast.',
      },
      financial: {
        operatingCostAoa: round(agg.operatingCostAoa, 0),
        energyCostAoa: round(agg.energyCostAoa, 0),
        maintenanceCostAoa: round(maintenanceCost, 0),
        revenueAoa: round(agg.revenueAoa, 0),
        marginAoa: round(agg.revenueAoa - agg.operatingCostAoa, 0),
        marginPct:
          agg.revenueAoa > 0
            ? round(((agg.revenueAoa - agg.operatingCostAoa) / agg.revenueAoa) * 100, 1)
            : 0,
        costPerTripAoa:
          agg.trips > 0 ? round(agg.operatingCostAoa / agg.trips, 0) : 0,
        costPerKm:
          agg.distanceKm > 0 ? round(agg.operatingCostAoa / agg.distanceKm, 0) : 0,
        costPerTonneAoa:
          agg.cargoT > 0 ? round(agg.operatingCostAoa / agg.cargoT, 0) : 0,
        costPerTonneKm:
          agg.tonneKm > 0 ? round(agg.operatingCostAoa / agg.tonneKm, 2) : 0,
        dieselCostPer100Km: round(34.7 * dieselPrice, 0),
        hydrogenCostPer100Km: round(8 * hydrogenPrice, 0),
      },
      environmental: {
        co2TtwKg: round(agg.co2TtwKg, 0),
        co2WtwKg: round(agg.co2WtwKg, 0),
        intensityKgPerTonneKm:
          agg.tonneKm > 0 ? round(agg.co2TtwKg / agg.tonneKm, 4) : 0,
        avoidedTtwKg: round(Math.max(0, baselineTtw - agg.co2TtwKg), 0),
        avoidedWtwKg: round(
          Math.max(0, (agg.distanceKm * 34.7 * 3.24) / 100 - agg.co2WtwKg),
          0,
        ),
        hydrogenPathway: 'Green hydrogen assumption (2.4 kg CO₂e/kg WTW)',
        note: 'Tank-to-wheel emissions treat hydrogen fuel-cell operation as zero CO₂; well-to-wheel includes the configured production pathway.',
      },
      charts: {
        monthlyTrend,
        byVehicle: [...vehicleBreakdown.values()]
          .sort((a, b) => b.distanceKm - a.distanceKm)
          .slice(0, 8),
        byRoute: [...routeBreakdown.values()]
          .sort((a, b) => b.distanceKm - a.distanceKm)
          .slice(0, 8),
        byCargo: [...cargoBreakdown.values()].sort((a, b) => b.tonnes - a.tonnes),
        byRegion: [...regionBreakdown.values()].sort((a, b) => b.trips - a.trips),
      },
    };
  }

  fleetComparison(input: Partial<FleetComparisonInput>) {
    const full: FleetComparisonInput = {
      fleetSize: input.fleetSize ?? 18,
      tripsPerWeek: input.tripsPerWeek ?? 3,
      distanceKm: input.distanceKm ?? 604.8,
      returnJourney: input.returnJourney ?? true,
      cargoWeightT: input.cargoWeightT ?? 30,
      workingWeeksPerYear: input.workingWeeksPerYear ?? 48,
      dieselConsumptionL100km: input.dieselConsumptionL100km ?? 34.5,
      hydrogenConsumptionKg100km: input.hydrogenConsumptionKg100km ?? 7.5,
      dieselPriceAoaPerL: input.dieselPriceAoaPerL ?? 265,
      hydrogenPriceAoaPerKg: input.hydrogenPriceAoaPerKg ?? 6500,
      dieselMaintenanceAoaPerKm: input.dieselMaintenanceAoaPerKm ?? 95,
      hydrogenMaintenanceAoaPerKm: input.hydrogenMaintenanceAoaPerKm ?? 70,
      dieselTtwKgPerL: input.dieselTtwKgPerL ?? 2.68,
      dieselWtwKgPerL: input.dieselWtwKgPerL ?? 3.24,
      hydrogenWtwKgPerKg: input.hydrogenWtwKgPerKg ?? 2.4,
      stationDailyCapacityKg: input.stationDailyCapacityKg ?? 400,
      truckRangeKm: input.truckRangeKm ?? 500,
      adoptionRatesPct: input.adoptionRatesPct ?? [0, 30, 50, 100],
    };
    return { input: full, result: calculateFleetComparison(full) };
  }

  transitionPlan(input: Partial<TransitionInput>) {
    const full: TransitionInput = {
      fleetSize: input.fleetSize ?? 18,
      targetAdoptionPct: input.targetAdoptionPct ?? 50,
      annualKmPerVehicle: input.annualKmPerVehicle ?? 120000,
      dieselConsumptionL100km: input.dieselConsumptionL100km ?? 34.5,
      hydrogenConsumptionKg100km: input.hydrogenConsumptionKg100km ?? 7.5,
      dieselPriceAoaPerL: input.dieselPriceAoaPerL ?? 265,
      hydrogenPriceAoaPerKg: input.hydrogenPriceAoaPerKg ?? 6500,
      dieselTruckCostAoa: input.dieselTruckCostAoa ?? 185_000_000,
      hydrogenTruckCostAoa: input.hydrogenTruckCostAoa ?? 320_000_000,
      stationCapexAoa: input.stationCapexAoa ?? 550_000_000,
      stationDailyCapacityKg: input.stationDailyCapacityKg ?? 400,
      years: input.years ?? 5,
      rampYears: input.rampYears ?? 3,
      dieselMaintenanceAoaPerKm: input.dieselMaintenanceAoaPerKm ?? 95,
      hydrogenMaintenanceAoaPerKm: input.hydrogenMaintenanceAoaPerKm ?? 70,
      dieselTtwKgPerL: input.dieselTtwKgPerL ?? 2.68,
      dieselWtwKgPerL: input.dieselWtwKgPerL ?? 3.24,
      hydrogenWtwKgPerKg: input.hydrogenWtwKgPerKg ?? 2.4,
    };
    return { input: full, result: calculateTransitionPlan(full) };
  }

  energyForecast(input: Partial<EnergyForecastInput>) {
    const full: EnergyForecastInput = {
      fleetSize: input.fleetSize ?? 18,
      tripsPerWeek: input.tripsPerWeek ?? 3,
      distanceKm: input.distanceKm ?? 604.8,
      returnJourney: input.returnJourney ?? true,
      dieselConsumptionL100km: input.dieselConsumptionL100km ?? 34.5,
      hydrogenConsumptionKg100km: input.hydrogenConsumptionKg100km ?? 7.5,
      adoptionPct: input.adoptionPct ?? 30,
      workingWeeksPerYear: input.workingWeeksPerYear ?? 48,
    };
    return { input: full, result: calculateEnergyForecast(full) };
  }

  energyPrices(organizationId: string) {
    const stations = this.db
      .collection('stations')
      .filter((s: EnergyStation) => s.organizationId === organizationId);
    return {
      prices: this.db
        .collection('energyPrices')
        .filter((p) => p.organizationId === organizationId),
      stationCount: stations.length,
    };
  }

  regions(organizationId: string) {
    const provinces = new Set(
      this.db
        .collection('locations')
        .filter(
          (location) =>
            location.organizationId === null ||
            location.organizationId === organizationId,
        )
        .map((location) => location.province),
    );
    return [...provinces].sort();
  }
}
