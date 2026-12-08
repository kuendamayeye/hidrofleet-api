import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EnergyStation,
  Location,
  Route,
  StationStatus,
} from '../../common/types';
import {
  cumulativeKm,
  haversineKm,
  newId,
  nowIso,
  round,
} from '../../common/utils';
import { DatabaseService } from '../../database/database.service';
import {
  CreateStationDto,
  FeasibilityDto,
  UpdateStationDto,
} from './energy-stations.dto';

const OPERATIONAL: StationStatus[] = ['existing', 'confirmed'];

interface ProjectedStation {
  station: EnergyStation;
  km: number;
  distanceFromRouteKm: number;
}

@Injectable()
export class EnergyStationsService {
  constructor(private readonly db: DatabaseService) {}

  list(
    organizationId: string,
    query: { status?: string; energyType?: string; search?: string } = {},
  ) {
    const search = query.search?.toLowerCase().trim();
    return this.db
      .collection('stations')
      .filter(
        (station) =>
          station.organizationId === organizationId ||
          station.status === 'existing',
      )
      .filter((station) =>
        query.status ? station.status === query.status : true,
      )
      .filter((station) =>
        query.energyType ? station.energyType === query.energyType : true,
      )
      .filter((station) =>
        search
          ? `${station.name} ${station.province}`
              .toLowerCase()
              .includes(search)
          : true,
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  summary(organizationId: string) {
    const stations = this.db
      .collection('stations')
      .filter((station) => station.organizationId === organizationId);
    const hydrogen = stations.filter((s) => s.energyType === 'hydrogen');
    return {
      total: stations.length,
      dieselExisting: stations.filter(
        (s) => s.energyType === 'diesel' && OPERATIONAL.includes(s.status),
      ).length,
      hydrogenConfirmed: hydrogen.filter((s) =>
        OPERATIONAL.includes(s.status),
      ).length,
      hydrogenProposed: hydrogen.filter((s) => s.status === 'proposed').length,
      hydrogenSimulated: hydrogen.filter((s) => s.status === 'simulated').length,
      hydrogenDailyCapacityKg: hydrogen.reduce(
        (sum, station) => sum + station.dailyCapacity,
        0,
      ),
      hydrogenStorageKg: hydrogen.reduce(
        (sum, station) => sum + station.storageCapacity,
        0,
      ),
      provinces: [...new Set(stations.map((s) => s.province))],
      note: 'Proposed and simulated hydrogen stations are planning assumptions, not operational facilities. Hydrogen prices are estimates.',
    };
  }

  private projectStations(route: Route): ProjectedStation[] {
    const cumulative = cumulativeKm(route.geometry);
    const geometryLength = cumulative[cumulative.length - 1] || 1;
    const scale = route.distanceKm / geometryLength;
    const hydrogen = this.db
      .collection('stations')
      .filter((station) => station.energyType === 'hydrogen');
    return hydrogen
      .map((station) => {
        let bestIndex = 0;
        let bestDistance = Number.POSITIVE_INFINITY;
        for (let i = 0; i < route.geometry.length; i++) {
          const distance = haversineKm(
            { lat: station.lat, lng: station.lng },
            { lat: route.geometry[i][0], lng: route.geometry[i][1] },
          );
          if (distance < bestDistance) {
            bestDistance = distance;
            bestIndex = i;
          }
        }
        return {
          station,
          km: round(cumulative[bestIndex] * scale, 1),
          distanceFromRouteKm: round(bestDistance, 1),
        };
      })
      .filter((entry) => entry.distanceFromRouteKm <= 15)
      .sort((a, b) => a.km - b.km);
  }

  detail(organizationId: string, id: string) {
    const station = this.db.findById<EnergyStation>('stations', id);
    if (
      !station ||
      (station.organizationId !== organizationId && station.status !== 'existing')
    ) {
      throw new NotFoundException('Station not found');
    }
    return station;
  }

  create(organizationId: string, dto: CreateStationDto) {
    const station: EnergyStation = {
      ...dto,
      id: newId('sta'),
      organizationId,
      createdAt: nowIso(),
    } as EnergyStation;
    this.db.insert('stations', station);
    return station;
  }

  update(organizationId: string, id: string, dto: UpdateStationDto) {
    const station = this.db.findById<EnergyStation>('stations', id);
    if (!station || station.organizationId !== organizationId) {
      throw new NotFoundException('Station not found');
    }
    return this.db.update('stations', id, dto as Partial<EnergyStation>);
  }

  remove(organizationId: string, id: string) {
    const station = this.db.findById<EnergyStation>('stations', id);
    if (!station || station.organizationId !== organizationId) {
      throw new NotFoundException('Station not found');
    }
    this.db.remove('stations', id);
    return { message: 'Station removed' };
  }

  feasibility(organizationId: string, dto: FeasibilityDto) {
    const route = this.db.findById<Route>('routes', dto.routeId);
    if (!route || route.organizationId !== organizationId) {
      throw new NotFoundException('Route not found');
    }
    if (!route.geometry || route.geometry.length < 2) {
      throw new BadRequestException('Route has no geometry for feasibility analysis');
    }
    const tankKg = dto.tankKg;
    const consumption = dto.consumptionKg100km;
    const reservePct = dto.reservePct ?? 10;
    const startLevelPct = dto.startLevelPct ?? 100;
    const rangeKm = dto.rangeKm ?? (tankKg / consumption) * 100;
    const usableRange = rangeKm * (1 - reservePct / 100);
    const projected = this.projectStations(route);
    const includeProposed = dto.includeProposed ?? true;
    const plannedStations = includeProposed
      ? projected
      : projected.filter((entry) => OPERATIONAL.includes(entry.station.status));
    const operationalStations = projected.filter((entry) =>
      OPERATIONAL.includes(entry.station.status),
    );

    const analyse = (stations: ProjectedStation[]) => {
      const gaps: {
        fromKm: number;
        toKm: number;
        lengthKm: number;
        reason: string;
      }[] = [];
      const stops: {
        stationId: string;
        name: string;
        km: number;
        status: StationStatus;
        distanceFromRouteKm: number;
      }[] = [];
      let position = 0;
      let guard = 0;
      while (position + usableRange < route.distanceKm - 0.5) {
        guard++;
        if (guard > 50) break;
        const reachable = stations.filter(
          (entry) => entry.km > position + 0.5 && entry.km <= position + usableRange + 0.5,
        );
        if (reachable.length === 0) {
          gaps.push({
            fromKm: position,
            toKm: Math.min(route.distanceKm, position + usableRange),
            lengthKm: round(
              Math.min(route.distanceKm, position + usableRange) - position,
              1,
            ),
            reason:
              stations.length === 0
                ? 'No hydrogen station is located on this corridor.'
                : 'No hydrogen station within usable truck range for this section.',
          });
          break;
        }
        const next = reachable[reachable.length - 1];
        stops.push({
          stationId: next.station.id,
          name: next.station.name,
          km: next.km,
          status: next.station.status,
          distanceFromRouteKm: next.distanceFromRouteKm,
        });
        position = next.km;
      }
      const lastStopKm = stops.length ? stops[stops.length - 1].km : 0;
      const fuelUsedAfterLastStop =
        ((route.distanceKm - lastStopKm) * consumption) / 100;
      const remainingKg = round(
        Math.max(0, tankKg * (startLevelPct / 100) - fuelUsedAfterLastStop),
        1,
      );
      return {
        stops,
        gaps,
        feasible: gaps.length === 0,
        maxGapKm: gaps.reduce((max, gap) => Math.max(max, gap.lengthKm), 0),
        remainingKg,
      };
    };

    const planned = analyse(plannedStations);
    const operational = analyse(operationalStations);
    const segments = [
      { km: 0, label: 'Route start' },
      ...projected.map((entry) => ({
        km: entry.km,
        label: `${entry.station.name} (${entry.station.status})`,
        stationId: entry.station.id,
      })),
      { km: route.distanceKm, label: 'Route end' },
    ];

    const totalEnergyKg = (route.distanceKm * consumption) / 100;
    return {
      route: {
        id: route.id,
        name: route.name,
        distanceKm: route.distanceKm,
        originName: this.db.findById<Location>('locations', route.originId)?.name,
        destinationName: this.db.findById<Location>('locations', route.destinationId)?.name,
        geometry: route.geometry,
      },
      inputs: {
        tankKg,
        consumptionKg100km: consumption,
        startLevelPct,
        reservePct,
        rangeKm: round(rangeKm, 0),
        usableRangeKm: round(usableRange, 0),
        includeProposed,
      },
      stations: projected.map((entry) => ({
        id: entry.station.id,
        name: entry.station.name,
        status: entry.station.status,
        km: entry.km,
        distanceFromRouteKm: entry.distanceFromRouteKm,
        priceAoaPerKg: entry.station.priceAoaPerUnit,
        storageCapacity: entry.station.storageCapacity,
        dailyCapacity: entry.station.dailyCapacity,
        pathway: entry.station.hydrogenPathway,
        operational: OPERATIONAL.includes(entry.station.status),
        province: entry.station.province,
      })),
      operationalStops: operational.stops,
      plannedStops: planned.stops,
      gaps: planned.gaps,
      operationalGaps: operational.gaps,
      feasibleWithOperational: operational.feasible,
      feasibleWithPlanned: planned.feasible,
      maxGapKm: planned.maxGapKm,
      remainingAtDestinationKg: planned.remainingKg,
      totalEnergyRequiredKg: round(totalEnergyKg, 1),
      refuelsRequired: planned.stops.length,
      segments,
      disclaimer:
        'Planning analysis only. Proposed and simulated stations are not operational. Confirmed on-the-ground hydrogen refuelling does not currently exist on this corridor in this demonstration dataset.',
    };
  }
}
