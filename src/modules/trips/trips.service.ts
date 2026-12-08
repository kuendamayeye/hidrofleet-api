import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuthUser,
  Driver,
  EnergyPrice,
  EmissionFactor,
  Location,
  Route,
  Trip,
  TripStatus,
  Vehicle,
} from '../../common/types';
import {
  SimulationInput,
  SimulationResult,
} from '../../common/simulation.types';
import { addHours, newId, nowIso, round } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';
import { calculateSimulation } from '../simulations/simulation.engine';
import {
  CreateRefuelDto,
  CreateTripDto,
  TRIP_STATUSES,
  UpdateTripDto,
} from './trips.dto';

const ALLOWED_TRANSITIONS: Record<TripStatus, TripStatus[]> = {
  draft: ['scheduled', 'assigned', 'cancelled'],
  scheduled: ['assigned', 'in_transit', 'cancelled'],
  assigned: ['in_transit', 'scheduled', 'cancelled'],
  in_transit: ['delayed', 'completed', 'cancelled'],
  delayed: ['in_transit', 'completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

@Injectable()
export class TripsService {
  constructor(private readonly db: DatabaseService) {}

  private price(energyType: 'diesel' | 'hydrogen'): number {
    const record = this.db
      .collection('energyPrices')
      .find((price: EnergyPrice) => price.energyType === energyType);
    return record?.priceAoaPerUnit ?? (energyType === 'diesel' ? 265 : 6500);
  }

  private factor(fuelType: EmissionFactor['fuelType'], fallback: number): number {
    return (
      this.db
        .collection('emissionFactors')
        .find((factor: EmissionFactor) => factor.fuelType === fuelType)
        ?.factorKgCo2ePerUnit ?? fallback
    );
  }

  private referenceDieselConsumption(vehicle: Vehicle): number {
    if (vehicle.energySource === 'hydrogen') {
      return Math.max(30, round(vehicle.avgConsumption * 4.6, 1));
    }
    if (vehicle.energySource === 'hybrid') {
      return round(vehicle.avgConsumption / 0.85, 1);
    }
    return vehicle.avgConsumption;
  }

  private buildSimulationInput(
    vehicle: Vehicle,
    routeDistanceKm: number,
    routeSource: SimulationInput['route']['routeSource'],
    cargoCategory: string,
    cargoWeightT: number,
    returnJourney: boolean,
    originName: string,
    destinationName: string,
  ): SimulationInput {
    const isHydrogen = vehicle.energySource === 'hydrogen';
    const isHybrid = vehicle.energySource === 'hybrid';
    return {
      vehicle: {
        name: `${vehicle.manufacturer} ${vehicle.model}`,
        powertrain: vehicle.energySource,
        payloadCapacityT: vehicle.maxPayloadT,
        gvwT: vehicle.gcwT,
        dieselConsumptionL100km: isHydrogen ? 0 : round(vehicle.avgConsumption / (isHybrid ? 0.85 : 1), 2),
        hydrogenConsumptionKg100km: isHydrogen ? vehicle.avgConsumption : 0,
        dieselTankL: isHydrogen ? 0 : vehicle.tankCapacity,
        hydrogenTankKg: isHydrogen ? vehicle.tankCapacity : 0,
        refuelDurationMin: isHydrogen ? 20 : 15,
        maxRangeKm: isHydrogen
          ? 500
          : Math.max(600, round((vehicle.tankCapacity / Math.max(vehicle.avgConsumption, 1)) * 100, 0)),
        maintenanceCostPerKmAoa: isHydrogen ? 70 : 95,
      },
      cargo: {
        category: cargoCategory,
        weightT: cargoWeightT,
        refrigeration: ['Packaged food', 'Agricultural produce', 'Beverages'].includes(
          cargoCategory,
        ),
        loadingHours: 2,
        unloadingHours: 2,
      },
      route: {
        originName,
        destinationName,
        distanceKm: routeDistanceKm,
        returnJourney,
        trips: 1,
        routeSource,
      },
      energy: {
        dieselPriceAoaPerL: this.price('diesel'),
        hydrogenPriceAoaPerKg: this.price('hydrogen'),
        dieselInitialLevelPct: 100,
        hydrogenInitialLevelPct: 100,
        reservePct: 10,
        dieselTtwKgCo2PerL: this.factor('diesel_ttw', 2.68),
        dieselWtwKgCo2PerL: this.factor('diesel_wtw', 3.24),
        hydrogenWtwKgCo2PerKg: this.factor('hydrogen_green_wtw', 2.4),
        hydrogenPathway: 'green',
        dieselReferenceL100km: this.referenceDieselConsumption(vehicle),
      },
      costs: {
        driverCostPerHourAoa: 3500,
        loadingCostPerHourAoa: 12000,
        routeExpensesPerTripAoa: 15000,
        otherCostAoa: 0,
      },
      conditions: {
        roadCondition: 'good',
        traffic: 'medium',
        terrain: 'rolling',
        weather: 'clear',
        drivingBehaviour: 'normal',
        maintenanceCondition: 'good',
        averageSpeedKmh: 62,
        restBreakMinutes: 45,
      },
    };
  }

  private computeMetrics(
    vehicle: Vehicle,
    trip: {
      distanceKm: number;
      routeSource: SimulationInput['route']['routeSource'];
      cargoCategory: string;
      cargoWeightT: number;
      returnJourney: boolean;
      originId: string;
      destinationId: string;
    },
  ): {
    result: SimulationResult;
    dieselL: number;
    hydrogenKg: number;
    energyCostAoa: number;
    operatingCostAoa: number;
    co2TtwKg: number;
    co2WtwKg: number;
    journeyHours: number;
  } {
    const input = this.buildSimulationInput(
      vehicle,
      trip.distanceKm,
      trip.routeSource,
      trip.cargoCategory,
      trip.cargoWeightT,
      trip.returnJourney,
      this.db.findById<Location>('locations', trip.originId)?.name ?? 'Origin',
      this.db.findById<Location>('locations', trip.destinationId)?.name ?? 'Destination',
    );
    const result = calculateSimulation(input);
    return {
      result,
      dieselL: result.energy.dieselConsumedL,
      hydrogenKg: result.energy.hydrogenConsumedKg,
      energyCostAoa: result.financial.energyCost,
      operatingCostAoa: result.financial.total,
      co2TtwKg: result.environmental.ttwKgCo2,
      co2WtwKg: result.environmental.wtwKgCo2,
      journeyHours: result.transport.journeyHoursPerTrip,
    };
  }

  private enrich(trip: Trip) {
    const vehicle = this.db.findById<Vehicle>('vehicles', trip.vehicleId);
    const driver = this.db.findById<Driver>('drivers', trip.driverId);
    const origin = this.db.findById<Location>('locations', trip.originId);
    const destination = this.db.findById<Location>('locations', trip.destinationId);
    return {
      ...trip,
      vehicleCode: vehicle?.code,
      vehicleName: vehicle ? `${vehicle.manufacturer} ${vehicle.model}` : undefined,
      vehicleEnergy: vehicle?.energySource,
      driverName: driver?.fullName,
      originName: origin?.name,
      destinationName: destination?.name,
      origin,
      destination,
    };
  }

  list(
    organizationId: string,
    query: {
      status?: string;
      vehicleId?: string;
      driverId?: string;
      from?: string;
      to?: string;
      search?: string;
      limit?: string;
    },
  ) {
    const search = query.search?.toLowerCase().trim();
    let trips = this.db
      .collection('trips')
      .filter((trip) => trip.organizationId === organizationId)
      .filter((trip) => (query.status ? trip.status === query.status : true))
      .filter((trip) => (query.vehicleId ? trip.vehicleId === query.vehicleId : true))
      .filter((trip) => (query.driverId ? trip.driverId === query.driverId : true))
      .filter((trip) =>
        query.from
          ? new Date(trip.plannedDeparture).getTime() >= new Date(query.from).getTime()
          : true,
      )
      .filter((trip) =>
        query.to
          ? new Date(trip.plannedDeparture).getTime() <= new Date(query.to).getTime()
          : true,
      )
      .map((trip) => this.enrich(trip))
      .filter((trip) =>
        search
          ? [
              trip.ref,
              trip.cargoCategory,
              trip.originName,
              trip.destinationName,
              trip.driverName,
              trip.vehicleCode,
            ]
              .join(' ')
              .toLowerCase()
              .includes(search)
          : true,
      )
      .sort(
        (a, b) =>
          new Date(b.plannedDeparture).getTime() -
          new Date(a.plannedDeparture).getTime(),
      );
    const limit = query.limit ? Math.min(500, parseInt(query.limit, 10)) : 500;
    trips = trips.slice(0, limit);
    return trips;
  }

  detail(organizationId: string, id: string) {
    const trip = this.db.findById<Trip>('trips', id);
    if (!trip || trip.organizationId !== organizationId) {
      throw new NotFoundException('Trip not found');
    }
    const route = trip.routeId
      ? this.db.findById<Route>('routes', trip.routeId)
      : undefined;
    const vehicle = this.db.findById<Vehicle>('vehicles', trip.vehicleId);
    const refuels = this.db
      .collection('refuelEvents')
      .filter((event) => event.tripId === trip.id)
      .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    return {
      ...this.enrich(trip),
      vehicle,
      route: route
        ? { ...route, originName: this.enrich(trip).originName, destinationName: this.enrich(trip).destinationName }
        : null,
      refuels,
      performance: {
        energyCostPerKm:
          trip.distanceKm > 0 ? trip.energyCostAoa / trip.distanceKm : 0,
        operatingCostPerKm:
          trip.distanceKm > 0 ? trip.operatingCostAoa / trip.distanceKm : 0,
        costPerTonne:
          trip.cargoWeightT > 0
            ? trip.operatingCostAoa / (trip.cargoWeightT * (trip.returnJourney ? 2 : 1))
            : 0,
        marginAoa: trip.revenueAoa - trip.operatingCostAoa,
        marginPct:
          trip.revenueAoa > 0
            ? ((trip.revenueAoa - trip.operatingCostAoa) / trip.revenueAoa) * 100
            : 0,
        ttwPerTonne:
          trip.cargoWeightT > 0 ? trip.co2TtwKg / trip.cargoWeightT : 0,
        plannedDurationHours:
          (new Date(trip.plannedArrival).getTime() -
            new Date(trip.plannedDeparture).getTime()) /
          3_600_000,
        actualDurationHours:
          trip.actualDeparture && trip.actualArrival
            ? (new Date(trip.actualArrival).getTime() -
                new Date(trip.actualDeparture).getTime()) /
              3_600_000
            : null,
      },
    };
  }

  create(organizationId: string, dto: CreateTripDto, user: AuthUser) {
    const vehicle = this.db.findById<Vehicle>('vehicles', dto.vehicleId);
    if (!vehicle || vehicle.organizationId !== organizationId) {
      throw new BadRequestException('Vehicle not found');
    }
    if (vehicle.status === 'archived') {
      throw new BadRequestException('Archived vehicles cannot be assigned');
    }
    const driver = this.db.findById<Driver>('drivers', dto.driverId);
    if (!driver || driver.organizationId !== organizationId) {
      throw new BadRequestException('Driver not found');
    }
    if (
      dto.plannedArrival &&
      new Date(dto.plannedArrival).getTime() <
        new Date(dto.plannedDeparture).getTime()
    ) {
      throw new BadRequestException('Planned arrival must be after departure');
    }
    const route = dto.routeId
      ? this.db.findById<Route>('routes', dto.routeId)
      : this.db
          .collection('routes')
          .find(
            (item) =>
              item.organizationId === organizationId &&
              item.originId === dto.originId &&
              item.destinationId === dto.destinationId,
          );
    const distanceKm = dto.distanceKm ?? route?.distanceKm;
    if (!distanceKm || distanceKm <= 0) {
      throw new BadRequestException(
        'A distance is required when no saved route exists for the origin and destination',
      );
    }
    const routeSource: SimulationInput['route']['routeSource'] = route
      ? route.source
      : 'manual';
    const returnJourney = dto.returnJourney ?? false;
    const metrics = this.computeMetrics(vehicle, {
      distanceKm,
      routeSource,
      cargoCategory: dto.cargoCategory,
      cargoWeightT: dto.cargoWeightT,
      returnJourney,
      originId: dto.originId,
      destinationId: dto.destinationId,
    });
    const plannedArrival =
      dto.plannedArrival ??
      addHours(dto.plannedDeparture, Math.max(2, metrics.journeyHours));
    const revenue =
      dto.revenueAoa ??
      round(
        dto.cargoWeightT *
          distanceKm *
          (dto.destinationId === 'loc_10' || dto.destinationId === 'loc_12'
            ? 72
            : 88) *
          (returnJourney ? 2 : 1),
        0,
      );
    const trip: Trip = {
      id: newId('trp'),
      organizationId,
      ref: `TRP-${new Date().getFullYear()}-${1000 + this.db.collection('trips').length + 1}`,
      originId: dto.originId,
      destinationId: dto.destinationId,
      routeId: route?.id,
      vehicleId: vehicle.id,
      driverId: driver.id,
      cargoCategory: dto.cargoCategory,
      cargoWeightT: dto.cargoWeightT,
      plannedDeparture: dto.plannedDeparture,
      plannedArrival,
      status: dto.status ?? 'scheduled',
      distanceKm,
      returnJourney,
      dieselL: metrics.dieselL,
      hydrogenKg: metrics.hydrogenKg,
      energyCostAoa: metrics.energyCostAoa,
      operatingCostAoa: metrics.operatingCostAoa,
      revenueAoa: revenue,
      co2TtwKg: metrics.co2TtwKg,
      co2WtwKg: metrics.co2WtwKg,
      onTime: true,
      emptyReturn: false,
      notes: dto.notes,
      createdBy: user.id,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    this.db.insert('trips', trip);
    this.db.audit(user, 'create', 'trip', trip.id);
    return this.enrich(trip);
  }

  update(organizationId: string, id: string, dto: UpdateTripDto) {
    const trip = this.db.findById<Trip>('trips', id);
    if (!trip || trip.organizationId !== organizationId) {
      throw new NotFoundException('Trip not found');
    }
    if (['completed', 'cancelled'].includes(trip.status)) {
      throw new BadRequestException('Completed or cancelled trips cannot be edited');
    }
    let vehicle = this.db.findById<Vehicle>('vehicles', trip.vehicleId);
    if (dto.vehicleId && dto.vehicleId !== trip.vehicleId) {
      vehicle = this.db.findById<Vehicle>('vehicles', dto.vehicleId);
      if (!vehicle || vehicle.organizationId !== organizationId) {
        throw new BadRequestException('Vehicle not found');
      }
    }
    if (!vehicle) throw new BadRequestException('Vehicle not found');
    const cargoWeightT = dto.cargoWeightT ?? trip.cargoWeightT;
    const cargoCategory = dto.cargoCategory ?? trip.cargoCategory;
    const returnJourney = dto.returnJourney ?? trip.returnJourney;
    const route = trip.routeId
      ? this.db.findById<Route>('routes', trip.routeId)
      : undefined;
    const metrics = this.computeMetrics(vehicle, {
      distanceKm: trip.distanceKm,
      routeSource: route?.source ?? 'manual',
      cargoCategory,
      cargoWeightT,
      returnJourney,
      originId: trip.originId,
      destinationId: trip.destinationId,
    });
    const updated = this.db.update('trips', id, {
      ...dto,
      ...(dto.vehicleId && dto.vehicleId !== trip.vehicleId
        ? {
            dieselL: metrics.dieselL,
            hydrogenKg: metrics.hydrogenKg,
            energyCostAoa: metrics.energyCostAoa,
            operatingCostAoa: metrics.operatingCostAoa,
            co2TtwKg: metrics.co2TtwKg,
            co2WtwKg: metrics.co2WtwKg,
          }
        : {}),
      ...(dto.cargoWeightT !== undefined || dto.cargoCategory !== undefined || dto.returnJourney !== undefined
        ? {
            dieselL: metrics.dieselL,
            hydrogenKg: metrics.hydrogenKg,
            energyCostAoa: metrics.energyCostAoa,
            operatingCostAoa: metrics.operatingCostAoa,
            co2TtwKg: metrics.co2TtwKg,
            co2WtwKg: metrics.co2WtwKg,
          }
        : {}),
      updatedAt: nowIso(),
    });
    return this.enrich(updated as Trip);
  }

  updateStatus(organizationId: string, id: string, status: TripStatus, note?: string) {
    const trip = this.db.findById<Trip>('trips', id);
    if (!trip || trip.organizationId !== organizationId) {
      throw new NotFoundException('Trip not found');
    }
    if (!TRIP_STATUSES.includes(status)) {
      throw new BadRequestException('Unknown trip status');
    }
    if (status === trip.status) return this.enrich(trip);
    if (!ALLOWED_TRANSITIONS[trip.status].includes(status)) {
      throw new BadRequestException(
        `Cannot move a trip from ${trip.status.replace('_', ' ')} to ${status.replace('_', ' ')}`,
      );
    }
    const patch: Partial<Trip> = { status, updatedAt: nowIso() };
    const vehicle = this.db.findById<Vehicle>('vehicles', trip.vehicleId);
    const driver = this.db.findById<Driver>('drivers', trip.driverId);
    if (status === 'in_transit' && !trip.actualDeparture) {
      patch.actualDeparture = nowIso();
    }
    if (status === 'completed') {
      patch.actualArrival = nowIso();
      patch.onTime = new Date(nowIso()).getTime() <= new Date(trip.plannedArrival).getTime();
      if (vehicle) {
        this.db.update('vehicles', vehicle.id, {
          status: vehicle.status === 'maintenance' ? 'maintenance' : 'active',
          mileageKm: round(vehicle.mileageKm + trip.distanceKm * (trip.returnJourney ? 2 : 1), 0),
          updatedAt: nowIso(),
        });
      }
      if (driver) {
        this.db.update('drivers', driver.id, {
          availability: 'available',
          totalTrips: driver.totalTrips + 1,
          totalKm: round(driver.totalKm + trip.distanceKm * (trip.returnJourney ? 2 : 1), 0),
        });
      }
    }
    if (['in_transit', 'delayed'].includes(status)) {
      if (vehicle && vehicle.status !== 'maintenance') {
        this.db.update('vehicles', vehicle.id, { status: 'in_transit', updatedAt: nowIso() });
      }
      if (driver) {
        this.db.update('drivers', driver.id, { availability: 'on_trip' });
      }
    }
    if (status === 'cancelled') {
      if (vehicle && vehicle.status !== 'maintenance') {
        this.db.update('vehicles', vehicle.id, { status: 'active', updatedAt: nowIso() });
      }
      if (driver) {
        this.db.update('drivers', driver.id, { availability: 'available' });
      }
    }
    if (note) {
      patch.notes = trip.notes ? `${trip.notes}\n${note}` : note;
    }
    const updated = this.db.update('trips', id, patch);
    return this.enrich(updated as Trip);
  }

  addRefuel(organizationId: string, tripId: string, dto: CreateRefuelDto) {
    const trip = this.db.findById<Trip>('trips', tripId);
    if (!trip || trip.organizationId !== organizationId) {
      throw new NotFoundException('Trip not found');
    }
    const event = {
      id: newId('rfe'),
      organizationId,
      tripId,
      energyType: dto.energyType,
      quantity: dto.quantity,
      unit: dto.energyType === 'diesel' ? ('L' as const) : ('kg' as const),
      pricePerUnit: dto.pricePerUnit,
      stationId: dto.stationId,
      at: dto.at ?? nowIso(),
    };
    this.db.insert('refuelEvents', event);
    return event;
  }

  remove(organizationId: string, id: string) {
    const trip = this.db.findById<Trip>('trips', id);
    if (!trip || trip.organizationId !== organizationId) {
      throw new NotFoundException('Trip not found');
    }
    if (!['draft', 'cancelled'].includes(trip.status)) {
      throw new BadRequestException('Only draft or cancelled trips can be deleted');
    }
    this.db.remove('trips', id);
    return { message: 'Trip deleted' };
  }

  options(organizationId: string) {
    return this.db
      .collection('trips')
      .filter((trip) => trip.organizationId === organizationId)
      .sort(
        (a, b) =>
          new Date(b.plannedDeparture).getTime() -
          new Date(a.plannedDeparture).getTime(),
      )
      .slice(0, 100)
      .map((trip) => ({
        id: trip.id,
        label: `${trip.ref} · ${trip.cargoCategory}`,
        status: trip.status,
      }));
  }
}
