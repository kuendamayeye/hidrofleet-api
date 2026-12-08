import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Driver, Location, Vehicle } from '../../common/types';
import { newId, nowIso } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';
import { CreateDriverDto, UpdateDriverDto } from './drivers.dto';

function licenseStatus(expiry: string): 'valid' | 'expiring' | 'expired' {
  const days = Math.ceil(
    (new Date(expiry).getTime() - Date.now()) / (1000 * 60 * 60 * 24),
  );
  if (days < 0) return 'expired';
  if (days <= 30) return 'expiring';
  return 'valid';
}

@Injectable()
export class DriversService {
  constructor(private readonly db: DatabaseService) {}

  private enrich(driver: Driver) {
    const vehicle = driver.vehicleId
      ? this.db.findById<Vehicle>('vehicles', driver.vehicleId)
      : undefined;
    return {
      ...driver,
      vehicleCode: vehicle?.code ?? null,
      vehiclePlate: vehicle?.plate ?? null,
      licenseStatus: licenseStatus(driver.licenseExpiry),
      daysToLicenseExpiry: Math.ceil(
        (new Date(driver.licenseExpiry).getTime() - Date.now()) /
          (1000 * 60 * 60 * 24),
      ),
    };
  }

  list(organizationId: string, query: { search?: string; availability?: string }) {
    const search = query.search?.toLowerCase().trim();
    return this.db
      .collection('drivers')
      .filter((driver) => driver.organizationId === organizationId)
      .filter((driver) =>
        query.availability
          ? driver.availability === query.availability
          : true,
      )
      .filter((driver) =>
        search
          ? [driver.fullName, driver.employeeId, driver.licenseNumber, driver.email]
              .join(' ')
              .toLowerCase()
              .includes(search)
          : true,
      )
      .map((driver) => this.enrich(driver))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  detail(organizationId: string, id: string) {
    const driver = this.db.findById<Driver>('drivers', id);
    if (!driver || driver.organizationId !== organizationId) {
      throw new NotFoundException('Driver not found');
    }
    const trips = this.db
      .collection('trips')
      .filter((trip) => trip.driverId === id)
      .sort(
        (a, b) =>
          new Date(b.plannedDeparture).getTime() -
          new Date(a.plannedDeparture).getTime(),
      );
    const completed = trips.filter((trip) => trip.status === 'completed');
    return {
      driver: this.enrich(driver),
      trips: trips.slice(0, 10).map((trip) => ({
        ...trip,
        origin: this.db.findById<Location>('locations', trip.originId)?.name,
        destination: this.db.findById<Location>('locations', trip.destinationId)?.name,
      })),
      performance: {
        totalTrips: trips.length,
        completedTrips: completed.length,
        distanceKm: completed.reduce(
          (sum, trip) =>
            sum + trip.distanceKm * (trip.returnJourney ? 2 : 1),
          0,
        ),
        onTimePct:
          completed.length > 0
            ? (completed.filter((trip) => trip.onTime).length /
                completed.length) *
              100
            : 0,
        co2TtwKg: completed.reduce((sum, trip) => sum + trip.co2TtwKg, 0),
        revenueAoa: completed.reduce((sum, trip) => sum + trip.revenueAoa, 0),
      },
    };
  }

  create(organizationId: string, dto: CreateDriverDto) {
    const duplicate = this.db
      .collection('drivers')
      .find(
        (driver) =>
          driver.organizationId === organizationId &&
          (driver.employeeId === dto.employeeId ||
            driver.email.toLowerCase() === dto.email.toLowerCase()),
      );
    if (duplicate) {
      throw new BadRequestException(
        'A driver with this employee ID or email already exists',
      );
    }
    const driver: Driver = {
      ...dto,
      id: newId('drv'),
      organizationId,
      availability: dto.availability ?? 'available',
      rating: dto.rating ?? 4.5,
      totalTrips: 0,
      totalKm: 0,
      joinedAt: nowIso(),
    } as Driver;
    this.db.insert('drivers', driver);
    if (dto.vehicleId) {
      this.db.update('vehicles', dto.vehicleId, {
        assignedDriverId: driver.id,
        updatedAt: nowIso(),
      });
    }
    return this.enrich(driver);
  }

  update(organizationId: string, id: string, dto: UpdateDriverDto) {
    const driver = this.db.findById<Driver>('drivers', id);
    if (!driver || driver.organizationId !== organizationId) {
      throw new NotFoundException('Driver not found');
    }
    if (dto.vehicleId !== undefined) {
      if (driver.vehicleId && driver.vehicleId !== dto.vehicleId) {
        this.db.update('vehicles', driver.vehicleId, {
          assignedDriverId: undefined,
        });
      }
      if (dto.vehicleId) {
        this.db.update('vehicles', dto.vehicleId, {
          assignedDriverId: id,
          updatedAt: nowIso(),
        });
      }
    }
    const updated = this.db.update('drivers', id, {
      ...dto,
      vehicleId: dto.vehicleId === null ? undefined : dto.vehicleId,
    } as Partial<Driver>);
    return this.enrich(updated as Driver);
  }

  remove(organizationId: string, id: string) {
    const driver = this.db.findById<Driver>('drivers', id);
    if (!driver || driver.organizationId !== organizationId) {
      throw new NotFoundException('Driver not found');
    }
    const activeTrips = this.db
      .collection('trips')
      .filter(
        (trip) =>
          trip.driverId === id &&
          ['scheduled', 'assigned', 'in_transit', 'delayed'].includes(
            trip.status,
          ),
      );
    if (activeTrips.length > 0) {
      throw new BadRequestException(
        'Driver has active trips. Reassign those trips before removing the driver.',
      );
    }
    if (driver.vehicleId) {
      this.db.update('vehicles', driver.vehicleId, {
        assignedDriverId: undefined,
      });
    }
    this.db.remove('drivers', id);
    return { message: 'Driver removed' };
  }
}
