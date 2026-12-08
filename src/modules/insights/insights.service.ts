import { Injectable } from '@nestjs/common';
import {
  Driver,
  EnergyStation,
  Location,
  Route,
  Trip,
  Vehicle,
} from '../../common/types';
import { cumulativeKm, haversineKm, round } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';

export interface InsightRisk {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: 'maintenance' | 'compliance' | 'operations' | 'energy';
  title: string;
  description: string;
  recommendation: string;
  link?: string;
}

@Injectable()
export class InsightsService {
  constructor(private readonly db: DatabaseService) {}

  private completedTrips(organizationId: string): Trip[] {
    return this.db
      .collection('trips')
      .filter(
        (trip) =>
          trip.organizationId === organizationId && trip.status === 'completed',
      );
  }

  backhaul(organizationId: string) {
    const trips = this.completedTrips(organizationId);
    const routes = this.db
      .collection('routes')
      .filter((route) => route.organizationId === organizationId);
    const locations = this.db
      .collection('locations')
      .filter(
        (location) =>
          location.organizationId === null ||
          location.organizationId === organizationId,
      );
    const locationName = (id: string) =>
      locations.find((location) => location.id === id)?.name ?? id;

    const grouped = new Map<
      string,
      {
        key: string;
        routeId?: string;
        originId: string;
        destinationId: string;
        lane: string;
        returnLane: string;
        trips: number;
        emptyReturns: number;
        returnJourneys: number;
        distanceKm: number;
        cargoT: number;
        revenueAoa: number;
        operatingCostAoa: number;
        co2TtwKg: number;
        cargoCategories: Set<string>;
      }
    >();

    for (const trip of trips) {
      const route = trip.routeId
        ? routes.find((item) => item.id === trip.routeId)
        : undefined;
      const key = trip.routeId ?? `${trip.originId}-${trip.destinationId}`;
      const entry =
        grouped.get(key) ??
        {
          key,
          routeId: trip.routeId,
          originId: trip.originId,
          destinationId: trip.destinationId,
          lane: `${locationName(trip.originId)} → ${locationName(trip.destinationId)}`,
          returnLane: `${locationName(trip.destinationId)} → ${locationName(trip.originId)}`,
          trips: 0,
          emptyReturns: 0,
          returnJourneys: 0,
          distanceKm: 0,
          cargoT: 0,
          revenueAoa: 0,
          operatingCostAoa: 0,
          co2TtwKg: 0,
          cargoCategories: new Set<string>(),
        };
      entry.trips += 1;
      if (trip.returnJourney) entry.returnJourneys += 1;
      if (trip.emptyReturn) entry.emptyReturns += 1;
      entry.distanceKm += trip.distanceKm * (trip.returnJourney ? 2 : 1);
      entry.cargoT += trip.cargoWeightT;
      entry.revenueAoa += trip.revenueAoa;
      entry.operatingCostAoa += trip.operatingCostAoa;
      entry.co2TtwKg += trip.co2TtwKg;
      entry.cargoCategories.add(trip.cargoCategory);
      grouped.set(key, entry);
      if (route) entry.key = route.id;
    }

    const lanes = [...grouped.values()]
      .map((entry) => {
        const emptyReturnPct =
          entry.trips > 0 ? (entry.emptyReturns / entry.trips) * 100 : 0;
        const avgDistance =
          entry.trips > 0 ? entry.distanceKm / entry.trips : 0;
        const avgCargo = entry.trips > 0 ? entry.cargoT / entry.trips : 0;
        const recoverableTonneKm =
          entry.emptyReturns * avgDistance * Math.max(avgCargo, 1);
        const estimatedRevenueRecoveredAoa = Math.round(
          recoverableTonneKm * 72,
        );
        const margin =
          entry.revenueAoa > 0
            ? ((entry.revenueAoa - entry.operatingCostAoa) / entry.revenueAoa) * 100
            : 0;
        return {
          routeId: entry.routeId,
          lane: entry.lane,
          returnLane: entry.returnLane,
          originId: entry.originId,
          destinationId: entry.destinationId,
          trips: entry.trips,
          returnJourneys: entry.returnJourneys,
          emptyReturns: entry.emptyReturns,
          emptyReturnPct: round(emptyReturnPct, 1),
          avgDistanceKm: round(avgDistance, 0),
          avgCargoT: round(avgCargo, 1),
          distanceKm: round(entry.distanceKm, 0),
          revenueAoa: round(entry.revenueAoa, 0),
          operatingCostAoa: round(entry.operatingCostAoa, 0),
          marginPct: round(margin, 1),
          co2TtwKg: round(entry.co2TtwKg, 0),
          cargoCategories: [...entry.cargoCategories],
          recoverableTonneKm: round(recoverableTonneKm, 0),
          estimatedRevenueRecoveredAoa,
          priority:
            emptyReturnPct >= 50 && entry.trips >= 3
              ? 'high'
              : emptyReturnPct >= 25 && entry.trips >= 2
                ? 'medium'
                : 'low',
          recommendation:
            emptyReturnPct >= 50
              ? `Develop a contracted return load on ${entry.returnLane}. Empty running is above half of trips on this lane.`
              : emptyReturnPct >= 25
                ? `Target partial return loads on ${entry.returnLane} to improve lane margin.`
                : `Maintain current backhaul arrangements on ${entry.returnLane}.`,
        };
      })
      .sort(
        (a, b) =>
          b.recoverableTonneKm - a.recoverableTonneKm ||
          b.emptyReturnPct - a.emptyReturnPct,
      );

    return {
      generatedAt: new Date().toISOString(),
      method:
        'Rule-based lane analysis of completed synthetic trips. Recoverable tonne-km assumes empty return legs are filled at the lane average cargo weight. Revenue recovery is an indicative planning rate, not a quotation.',
      totals: {
        lanes: lanes.length,
        trips: trips.length,
        emptyReturns: trips.filter((trip) => trip.emptyReturn).length,
        recoverableTonneKm: round(
          lanes.reduce((sum, lane) => sum + lane.recoverableTonneKm, 0),
          0,
        ),
        estimatedRevenueRecoveredAoa: lanes.reduce(
          (sum, lane) => sum + lane.estimatedRevenueRecoveredAoa,
          0,
        ),
      },
      lanes,
    };
  }

  stationOpportunities(organizationId: string, usableRangeKm = 380) {
    const routes = this.db
      .collection('routes')
      .filter((route) => route.organizationId === organizationId);
    const stations = this.db
      .collection('stations')
      .filter(
        (station) =>
          station.organizationId === organizationId &&
          station.energyType === 'hydrogen',
      );
    const trips = this.completedTrips(organizationId);
    const locations = this.db
      .collection('locations')
      .filter(
        (location) =>
          location.organizationId === null ||
          location.organizationId === organizationId,
      );
    const location = (id: string) =>
      locations.find((item) => item.id === id)?.name ?? id;

    const opportunities: {
      id: string;
      routeId: string;
      routeName: string;
      label: string;
      km: number;
      lat: number;
      lng: number;
      nearestTown: string;
      priority: 'high' | 'medium' | 'low';
      status: 'proposed';
      existingStations: number;
      operationalStations: number;
      corridorTrips: number;
      estimatedDailyHydrogenKg: number;
      rationale: string;
      recommendedAction: string;
    }[] = [];

    for (const route of routes) {
      if (!route.geometry || route.geometry.length < 2) continue;
      const cumulative = cumulativeKm(route.geometry);
      const geometryLength = cumulative[cumulative.length - 1] || 1;
      const scale = route.distanceKm / geometryLength;
      const corridorStations = stations
        .map((station) => {
          let bestIndex = 0;
          let bestDistance = Number.POSITIVE_INFINITY;
          for (let index = 0; index < route.geometry.length; index++) {
            const distance = haversineKm(
              { lat: station.lat, lng: station.lng },
              {
                lat: route.geometry[index][0],
                lng: route.geometry[index][1],
              },
            );
            if (distance < bestDistance) {
              bestDistance = distance;
              bestIndex = index;
            }
          }
          return {
            station,
            km: cumulative[bestIndex] * scale,
            offsetKm: bestDistance,
          };
        })
        .filter((entry) => entry.offsetKm <= 15)
        .sort((a, b) => a.km - b.km);
      const operationalStations = corridorStations.filter((entry) =>
        ['existing', 'confirmed'].includes(entry.station.status),
      );
      const corridorTrips = trips.filter(
        (trip) =>
          trip.routeId === route.id ||
          (trip.originId === route.originId &&
            trip.destinationId === route.destinationId),
      );
      const hydrogenTrips = corridorTrips.filter(
        (trip) =>
          this.db.findById<Vehicle>('vehicles', trip.vehicleId)?.energySource ===
          'hydrogen',
      );
      const annualHydrogenKg = corridorTrips.reduce(
        (sum, trip) => sum + trip.hydrogenKg,
        0,
      );
      const estimatedDaily = hydrogenTrips.length
        ? annualHydrogenKg / 90
        : (corridorTrips.length / 90) * 7.5 * (route.distanceKm / 100) * 0.3;

      let position = 0;
      let guard = 0;
      while (position + usableRangeKm < route.distanceKm - 30 && guard < 12) {
        guard += 1;
        const reachable = operationalStations.filter(
          (entry) =>
            entry.km > position + 5 &&
            entry.km <= position + usableRangeKm,
        );
        if (reachable.length > 0) {
          position = reachable[reachable.length - 1].km;
          continue;
        }
        const candidateKm = Math.min(
          route.distanceKm - 30,
          position + usableRangeKm,
        );
        const targetCumulative = candidateKm / scale;
        let bestIndex = 0;
        let bestGap = Number.POSITIVE_INFINITY;
        for (let index = 0; index < cumulative.length; index++) {
          const gap = Math.abs(cumulative[index] - targetCumulative);
          if (gap < bestGap) {
            bestGap = gap;
            bestIndex = index;
          }
        }
        const [lat, lng] = route.geometry[bestIndex];
        let nearestTown = 'corridor waypoint';
        let nearestDistance = Number.POSITIVE_INFINITY;
        for (const loc of locations) {
          const distance = haversineKm({ lat, lng }, loc);
          if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestTown = loc.name;
          }
        }
        const dailyDemand = Math.max(40, round(estimatedDaily, 0));
        opportunities.push({
          id: `opp_${route.id}_${Math.round(candidateKm)}`,
          routeId: route.id,
          routeName: route.name,
          label: `${location(route.originId)} → ${location(route.destinationId)} candidate stop at ${round(candidateKm, 0)} km`,
          km: round(candidateKm, 0),
          lat: round(lat, 5),
          lng: round(lng, 5),
          nearestTown,
          priority:
            corridorTrips.length >= 10 || dailyDemand >= 120
              ? 'high'
              : corridorTrips.length >= 3
                ? 'medium'
                : 'low',
          status: 'proposed',
          existingStations: corridorStations.length,
          operationalStations: operationalStations.length,
          corridorTrips: corridorTrips.length,
          estimatedDailyHydrogenKg: dailyDemand,
          rationale:
            'No operational hydrogen station is within usable truck range on this section of the corridor. The proposed stop would close a coverage gap only if demand and supply are validated.',
          recommendedAction:
            'Screen sites near the waypoint, confirm grid or renewable power, secure offtake, and complete engineering and permitting before any investment decision.',
        });
        position = candidateKm;
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      method:
        'Coverage-gap heuristic using route geometry, a configurable usable hydrogen range and the synthetic station register. Opportunities are colour-labelled proposals only, not planned or funded stations.',
      usableRangeKm,
      opportunities: opportunities.sort((a, b) => {
        const rank = { high: 0, medium: 1, low: 2 };
        return rank[a.priority] - rank[b.priority] || b.corridorTrips - a.corridorTrips;
      }),
      notes: [
        'No operational hydrogen refuelling exists on the demo corridor in this dataset.',
        'Demand estimates are order-of-magnitude planning figures derived from synthetic trips.',
        'A candidate location is not a station: it still needs supply, land, power, permits, safety cases and offtake.',
      ],
    };
  }

  risks(organizationId: string): {
    generatedAt: string;
    score: number;
    level: 'low' | 'moderate' | 'elevated' | 'high';
    risks: InsightRisk[];
    counts: { critical: number; warning: number; info: number };
  } {
    const now = Date.now();
    const risks: InsightRisk[] = [];
    const drivers = this.db
      .collection('drivers')
      .filter((driver) => driver.organizationId === organizationId);
    const vehicles = this.db
      .collection('vehicles')
      .filter(
        (vehicle) =>
          vehicle.organizationId === organizationId &&
          vehicle.status !== 'archived',
      );
    const maintenance = this.db
      .collection('maintenance')
      .filter((record) => record.organizationId === organizationId);
    const trips = this.db
      .collection('trips')
      .filter((trip) => trip.organizationId === organizationId);
    const stations = this.db
      .collection('stations')
      .filter(
        (station) =>
          station.organizationId === organizationId &&
          station.energyType === 'hydrogen',
      );

    for (const driver of drivers) {
      const days = Math.ceil(
        (new Date(driver.licenseExpiry).getTime() - now) / 86400_000,
      );
      if (days < 0) {
        risks.push({
          id: `risk_licence_${driver.id}`,
          severity: 'critical',
          category: 'compliance',
          title: `${driver.fullName}'s driving licence has expired`,
          description: `Licence ${driver.licenseNumber} expired ${Math.abs(days)} day(s) ago.`,
          recommendation: 'Suspend trip assignment until the licence is renewed.',
          link: '/drivers',
        });
      } else if (days <= 30) {
        risks.push({
          id: `risk_licence_${driver.id}`,
          severity: 'warning',
          category: 'compliance',
          title: `${driver.fullName}'s driving licence expires in ${days} day(s)`,
          description: `Licence ${driver.licenseNumber} requires renewal.`,
          recommendation: 'Schedule renewal and keep a copy on file.',
          link: '/drivers',
        });
      }
    }

    for (const vehicle of vehicles) {
      if (!vehicle.insuranceExpiry) continue;
      const days = Math.ceil(
        (new Date(vehicle.insuranceExpiry).getTime() - now) / 86400_000,
      );
      if (days < 0) {
        risks.push({
          id: `risk_insurance_${vehicle.id}`,
          severity: 'critical',
          category: 'compliance',
          title: `${vehicle.code} insurance has expired`,
          description: `Insurance expired ${Math.abs(days)} day(s) ago.`,
          recommendation: 'Remove the vehicle from service until cover is renewed.',
          link: '/fleet',
        });
      } else if (days <= 30) {
        risks.push({
          id: `risk_insurance_${vehicle.id}`,
          severity: 'warning',
          category: 'compliance',
          title: `${vehicle.code} insurance expires in ${days} day(s)`,
          description: `Policy expires on ${new Date(vehicle.insuranceExpiry).toLocaleDateString('en-GB')}.`,
          recommendation: 'Renew before the expiry date to avoid downtime.',
          link: '/fleet',
        });
      }
    }

    for (const record of maintenance) {
      const vehicle = vehicles.find((item) => item.id === record.vehicleId);
      const overdue =
        record.status === 'overdue' ||
        (record.status === 'scheduled' &&
          new Date(record.scheduledDate).getTime() < now);
      if (overdue) {
        risks.push({
          id: `risk_maintenance_${record.id}`,
          severity: 'critical',
          category: 'maintenance',
          title: `${vehicle?.code ?? 'Vehicle'} has overdue maintenance`,
          description: record.description,
          recommendation: 'Book the vehicle into the workshop and confirm parts availability.',
          link: '/maintenance',
        });
      } else if (
        record.status === 'scheduled' &&
        new Date(record.scheduledDate).getTime() <= now + 14 * 86400_000
      ) {
        risks.push({
          id: `risk_maintenance_${record.id}`,
          severity: 'info',
          category: 'maintenance',
          title: `${vehicle?.code ?? 'Vehicle'} service due soon`,
          description: `${record.description} — scheduled ${new Date(record.scheduledDate).toLocaleDateString('en-GB')}.`,
          recommendation: 'Confirm the workshop slot and driver availability.',
          link: '/maintenance',
        });
      }
    }

    const inMaintenance = vehicles.filter(
      (vehicle) => vehicle.status === 'maintenance',
    ).length;
    if (vehicles.length > 0 && inMaintenance / vehicles.length >= 0.15) {
      risks.push({
        id: 'risk_availability',
        severity: 'warning',
        category: 'operations',
        title: 'Fleet availability is constrained',
        description: `${inMaintenance} of ${vehicles.length} active vehicles are in maintenance (${round((inMaintenance / vehicles.length) * 100, 1)}%).`,
        recommendation: 'Prioritise return-to-service work and review the rental or pool plan.',
        link: '/maintenance',
      });
    }

    const delayed = trips.filter((trip) => trip.status === 'delayed').length;
    if (delayed > 0) {
      risks.push({
        id: 'risk_delays',
        severity: delayed >= 3 ? 'warning' : 'info',
        category: 'operations',
        title: `${delayed} trip(s) marked delayed`,
        description: 'Delayed trips can cascade into missed backhauls and driver hours breaches.',
        recommendation: 'Check corridor conditions and notify customers with revised ETAs.',
        link: '/trips',
      });
    }

    const emptyReturn = trips.filter((trip) => trip.emptyReturn).length;
    if (trips.length > 0 && emptyReturn / trips.length >= 0.2) {
      risks.push({
        id: 'risk_empty_running',
        severity: 'warning',
        category: 'operations',
        title: 'High empty-running share',
        description: `${emptyReturn} of ${trips.length} recorded trips have an empty return leg (${round((emptyReturn / trips.length) * 100, 1)}%).`,
        recommendation: 'Review backhaul opportunities on the most affected lanes.',
        link: '/insights',
      });
    }

    const hydrogenVehicles = vehicles.filter(
      (vehicle) => vehicle.energySource === 'hydrogen',
    );
    const operationalHydrogen = stations.filter((station) =>
      ['existing', 'confirmed'].includes(station.status),
    );
    if (hydrogenVehicles.length > 0 && operationalHydrogen.length === 0) {
      risks.push({
        id: 'risk_hydrogen_infrastructure',
        severity: 'critical',
        category: 'energy',
        title: 'Hydrogen fleet has no operational refuelling station',
        description: `${hydrogenVehicles.length} hydrogen vehicle(s) are in the operating fleet, but the dataset contains no operational hydrogen station on the demo corridor.`,
        recommendation: 'Treat hydrogen operations as a simulation only until supply and refuelling are contracted.',
        link: '/infrastructure',
      });
    }

    const info = trips.filter((trip) => trip.status === 'in_transit').length;
    if (info > 0) {
      risks.push({
        id: 'risk_in_transit',
        severity: 'info',
        category: 'operations',
        title: `${info} trip(s) currently in transit`,
        description: 'Live trips should be monitored for arrival and refuelling exceptions.',
        recommendation: 'Review the operations board during the next dispatch window.',
        link: '/trips',
      });
    }

    const weights = { critical: 25, warning: 8, info: 2 };
    const raw = risks.reduce((sum, risk) => sum + weights[risk.severity], 0);
    const score = Math.min(100, raw);
    const level =
      score >= 60
        ? 'high'
        : score >= 30
          ? 'elevated'
          : score >= 10
            ? 'moderate'
            : 'low';
    return {
      generatedAt: new Date().toISOString(),
      score,
      level,
      risks: risks.sort((a, b) => {
        const rank = { critical: 0, warning: 1, info: 2 };
        return rank[a.severity] - rank[b.severity];
      }),
      counts: {
        critical: risks.filter((risk) => risk.severity === 'critical').length,
        warning: risks.filter((risk) => risk.severity === 'warning').length,
        info: risks.filter((risk) => risk.severity === 'info').length,
      },
    };
  }

  overview(organizationId: string) {
    const backhaul = this.backhaul(organizationId);
    const opportunities = this.stationOpportunities(organizationId);
    const risks = this.risks(organizationId);
    return {
      generatedAt: new Date().toISOString(),
      backhaul: {
        totals: backhaul.totals,
        topLanes: backhaul.lanes.slice(0, 4),
      },
      opportunities: {
        total: opportunities.opportunities.length,
        top: opportunities.opportunities.slice(0, 4),
        usableRangeKm: opportunities.usableRangeKm,
      },
      risks: {
        score: risks.score,
        level: risks.level,
        counts: risks.counts,
        top: risks.risks.slice(0, 6),
      },
      notes: [
        'Insights are rule-based and deterministic, not machine learning.',
        'Station opportunities are proposals for screening only and are not operational infrastructure.',
      ],
    };
  }
}
