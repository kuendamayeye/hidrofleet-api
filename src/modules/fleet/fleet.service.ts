import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser, Driver, Location, Trip, Vehicle } from '../../common/types';
import { newId, nowIso } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';
import {
  CreateVehicleDto,
  ImportVehiclesDto,
  UpdateVehicleDto,
} from './fleet.dto';

@Injectable()
export class FleetService {
  constructor(private readonly db: DatabaseService) {}

  private enrich(vehicle: Vehicle) {
    const driver = vehicle.assignedDriverId
      ? this.db.findById<Driver>('drivers', vehicle.assignedDriverId)
      : undefined;
    const location = this.db.findById<Location>(
      'locations',
      vehicle.locationId,
    );
    return {
      ...vehicle,
      driverName: driver?.fullName ?? null,
      locationName: location?.name ?? null,
      province: location?.province ?? null,
    };
  }

  list(
    organizationId: string,
    query: {
      status?: string;
      energySource?: string;
      search?: string;
      includeArchived?: string;
    },
  ) {
    const search = query.search?.toLowerCase().trim();
    return this.db
      .collection('vehicles')
      .filter((vehicle) => vehicle.organizationId === organizationId)
      .filter((vehicle) =>
        query.includeArchived === 'true' ? true : vehicle.status !== 'archived',
      )
      .filter((vehicle) =>
        query.status ? vehicle.status === query.status : true,
      )
      .filter((vehicle) =>
        query.energySource ? vehicle.energySource === query.energySource : true,
      )
      .filter((vehicle) =>
        search
          ? [vehicle.code, vehicle.plate, vehicle.manufacturer, vehicle.model]
              .join(' ')
              .toLowerCase()
              .includes(search)
          : true,
      )
      .map((vehicle) => this.enrich(vehicle))
      .sort((a, b) => a.code.localeCompare(b.code));
  }

  detail(organizationId: string, id: string) {
    const vehicle = this.db.findById<Vehicle>('vehicles', id);
    if (!vehicle || vehicle.organizationId !== organizationId) {
      throw new NotFoundException('Vehicle not found');
    }
    const trips = this.db
      .collection('trips')
      .filter((trip) => trip.vehicleId === id)
      .sort(
        (a, b) =>
          new Date(b.plannedDeparture).getTime() -
          new Date(a.plannedDeparture).getTime(),
      );
    const completed = trips.filter((trip) => trip.status === 'completed');
    const maintenance = this.db
      .collection('maintenance')
      .filter((record) => record.vehicleId === id)
      .sort(
        (a, b) =>
          new Date(b.scheduledDate).getTime() -
          new Date(a.scheduledDate).getTime(),
      );
    const totalDistance = completed.reduce(
      (sum, trip) => sum + trip.distanceKm * (trip.returnJourney ? 2 : 1),
      0,
    );
    const dieselL = completed.reduce((sum, trip) => sum + trip.dieselL, 0);
    const hydrogenKg = completed.reduce(
      (sum, trip) => sum + trip.hydrogenKg,
      0,
    );
    const stats = {
      totalTrips: trips.length,
      completedTrips: completed.length,
      totalDistanceKm: Math.round(totalDistance),
      dieselL: Math.round(dieselL),
      hydrogenKg: Math.round(hydrogenKg),
      energyCostAoa: Math.round(
        completed.reduce((sum, trip) => sum + trip.energyCostAoa, 0),
      ),
      operatingCostAoa: Math.round(
        completed.reduce((sum, trip) => sum + trip.operatingCostAoa, 0),
      ),
      co2TtwKg: Math.round(
        completed.reduce((sum, trip) => sum + trip.co2TtwKg, 0),
      ),
      maintenanceCostAoa: maintenance.reduce(
        (sum, record) => sum + record.costAoa,
        0,
      ),
      maintenanceDowntimeHours: maintenance.reduce(
        (sum, record) => sum + record.downtimeHours,
        0,
      ),
      averageDieselPer100Km:
        totalDistance > 0 ? (dieselL / totalDistance) * 100 : 0,
      averageHydrogenPer100Km:
        totalDistance > 0 ? (hydrogenKg / totalDistance) * 100 : 0,
      utilisationPct:
        trips.length > 0 ? (completed.length / trips.length) * 100 : 0,
    };
    const upcoming = maintenance.find(
      (record) =>
        record.status === 'scheduled' &&
        new Date(record.scheduledDate).getTime() > Date.now(),
    );
    return {
      vehicle: this.enrich(vehicle),
      stats,
      recentTrips: trips.slice(0, 8).map((trip) => ({
        ...trip,
        origin: this.db.findById<Location>('locations', trip.originId)?.name,
        destination: this.db.findById<Location>('locations', trip.destinationId)?.name,
      })),
      maintenance,
      nextMaintenance: upcoming ?? null,
      energyCurve: completed
        .slice(0, 12)
        .reverse()
        .map((trip) => ({
          date: trip.plannedDeparture,
          dieselL: trip.dieselL,
          hydrogenKg: trip.hydrogenKg,
          distanceKm: trip.distanceKm,
        })),
    };
  }

  create(organizationId: string, dto: CreateVehicleDto) {
    const duplicate = this.db
      .collection('vehicles')
      .find(
        (vehicle) =>
          vehicle.organizationId === organizationId &&
          vehicle.plate.toLowerCase() === dto.plate.toLowerCase(),
      );
    if (duplicate) {
      throw new BadRequestException(`Plate ${dto.plate} is already registered`);
    }
    const vehicle: Vehicle = {
      ...dto,
      id: newId('veh'),
      organizationId,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    } as Vehicle;
    this.db.insert('vehicles', vehicle);
    return this.enrich(vehicle);
  }

  update(organizationId: string, id: string, dto: UpdateVehicleDto) {
    const vehicle = this.db.findById<Vehicle>('vehicles', id);
    if (!vehicle || vehicle.organizationId !== organizationId) {
      throw new NotFoundException('Vehicle not found');
    }
    if (dto.plate) {
      const duplicate = this.db
        .collection('vehicles')
        .find(
          (item) =>
            item.organizationId === organizationId &&
            item.id !== id &&
            item.plate.toLowerCase() === dto.plate!.toLowerCase(),
        );
      if (duplicate) {
        throw new BadRequestException(`Plate ${dto.plate} is already registered`);
      }
    }
    if (dto.assignedDriverId !== undefined && dto.assignedDriverId !== null) {
      const driver = this.db.findById('drivers', dto.assignedDriverId);
      if (!driver) throw new BadRequestException('Assigned driver not found');
      this.db.update('drivers', driver.id, { vehicleId: id });
    }
    if (
      dto.assignedDriverId === null ||
      (vehicle.assignedDriverId && dto.assignedDriverId && vehicle.assignedDriverId !== dto.assignedDriverId)
    ) {
      if (vehicle.assignedDriverId) {
        this.db.update('drivers', vehicle.assignedDriverId, { vehicleId: undefined });
      }
    }
    const updated = this.db.update('vehicles', id, {
      ...dto,
      assignedDriverId:
        dto.assignedDriverId === null ? undefined : dto.assignedDriverId,
      updatedAt: nowIso(),
    } as Partial<Vehicle>);
    return this.enrich(updated as Vehicle);
  }

  archive(organizationId: string, id: string, user: AuthUser) {
    const vehicle = this.db.findById<Vehicle>('vehicles', id);
    if (!vehicle || vehicle.organizationId !== organizationId) {
      throw new NotFoundException('Vehicle not found');
    }
    if (vehicle.assignedDriverId) {
      this.db.update('drivers', vehicle.assignedDriverId, { vehicleId: undefined });
    }
    this.db.update('vehicles', id, {
      status: 'archived',
      assignedDriverId: undefined,
      archivedAt: nowIso(),
      updatedAt: nowIso(),
    });
    this.db.audit(user, 'archive', 'vehicle', id);
    return { message: 'Vehicle archived' };
  }

  restore(organizationId: string, id: string) {
    const vehicle = this.db.findById<Vehicle>('vehicles', id);
    if (!vehicle || vehicle.organizationId !== organizationId) {
      throw new NotFoundException('Vehicle not found');
    }
    return this.db.update('vehicles', id, {
      status: 'idle',
      archivedAt: undefined,
      updatedAt: nowIso(),
    });
  }

  import(organizationId: string, dto: ImportVehiclesDto) {
    const rows = dto.vehicles ?? dto.rows ?? [];
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new BadRequestException('No vehicle rows supplied');
    }
    if (rows.length > 200) {
      throw new BadRequestException('A maximum of 200 vehicles can be imported at once');
    }
    let created = 0;
    const errors: string[] = [];
    for (const row of rows) {
      try {
        this.create(organizationId, row);
        created++;
      } catch (error) {
        errors.push(
          `${row?.plate ?? 'row'}: ${error instanceof Error ? error.message : 'invalid row'}`,
        );
      }
    }
    return { created, errors, total: rows.length };
  }

  options(organizationId: string) {
    return this.db
      .collection('vehicles')
      .filter(
        (vehicle) =>
          vehicle.organizationId === organizationId &&
          vehicle.status !== 'archived',
      )
      .map((vehicle) => ({
        id: vehicle.id,
        label: `${vehicle.code} · ${vehicle.manufacturer} ${vehicle.model}`,
        plate: vehicle.plate,
        energySource: vehicle.energySource,
        maxPayloadT: vehicle.maxPayloadT,
        status: vehicle.status,
      }));
  }
}
