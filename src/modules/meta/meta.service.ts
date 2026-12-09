import { Injectable, NotFoundException } from '@nestjs/common';
import {
  Driver,
  EnergyPrice,
  Location,
  Route,
  Vehicle,
} from '../../common/types';
import { SimulationInput } from '../../common/simulation.types';
import { round } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';

export interface SimulationDefaultsQuery {
  vehicleId?: string;
  routeId?: string;
  cargoWeightT?: number;
  returnJourney?: boolean;
  trips?: number;
}

@Injectable()
export class MetaService {
  constructor(private readonly db: DatabaseService) {}

  private prices(organizationId: string) {
    const prices = this.db
      .collection('energyPrices')
      .filter((price) => price.organizationId === organizationId);
    const diesel = prices.find((price) => price.energyType === 'diesel');
    const hydrogen = prices.find((price) => price.energyType === 'hydrogen');
    return { prices, diesel, hydrogen };
  }

  private factor(fuelType: string, fallback: number): number {
    return (
      this.db
        .collection('emissionFactors')
        .find((factor) => factor.fuelType === fuelType)?.factorKgCo2ePerUnit ??
      fallback
    );
  }

  energyPrices(organizationId: string) {
    const { prices } = this.prices(organizationId);
    return {
      prices,
      emissionFactors: this.db.collection('emissionFactors'),
      dataMode: 'synthetic-demo',
      notes: [
        'Energy prices are synthetic organisational assumptions for the demonstration.',
        'Hydrogen is always priced per kilogram, never per litre.',
        'Diesel emissions are split into tank-to-wheel and well-to-wheel factors.',
        'Hydrogen fuel cells have zero tank-to-wheel CO₂; well-to-wheel depends on the production pathway.',
      ],
    };
  }

  options(organizationId: string) {
    const vehicles = this.db
      .collection('vehicles')
      .filter(
        (vehicle) =>
          vehicle.organizationId === organizationId &&
          vehicle.status !== 'archived',
      )
      .map((vehicle) => ({
        id: vehicle.id,
        code: vehicle.code,
        plate: vehicle.plate,
        label: `${vehicle.code} · ${vehicle.manufacturer} ${vehicle.model}`,
        manufacturer: vehicle.manufacturer,
        model: vehicle.model,
        energySource: vehicle.energySource,
        maxPayloadT: vehicle.maxPayloadT,
        tankCapacity: vehicle.tankCapacity,
        tankUnit: vehicle.tankUnit,
        avgConsumption: vehicle.avgConsumption,
        status: vehicle.status,
      }));
    const routes = this.db
      .collection('routes')
      .filter((route) => route.organizationId === organizationId)
      .map((route) => ({
        id: route.id,
        name: route.name,
        originId: route.originId,
        destinationId: route.destinationId,
        distanceKm: route.distanceKm,
        durationHours: route.durationHours,
        source: route.source,
      }));
    const locations = this.db
      .collection('locations')
      .filter(
        (location) =>
          location.organizationId === null ||
          location.organizationId === organizationId,
      );
    const cargoCategories = [
      ...new Set(
        this.db
          .collection('trips')
          .filter((trip) => trip.organizationId === organizationId)
          .map((trip) => trip.cargoCategory),
      ),
    ].sort();
    const drivers = this.db
      .collection('drivers')
      .filter((driver) => driver.organizationId === organizationId)
      .map((driver) => ({
        id: driver.id,
        fullName: driver.fullName,
        availability: driver.availability,
        vehicleId: driver.vehicleId,
      }));
    return {
      vehicles,
      routes,
      locations,
      cargoCategories:
        cargoCategories.length > 0
          ? cargoCategories
          : ['General cargo', 'Fuel products', 'Agricultural produce'],
      drivers,
    };
  }

  simulationDefaults(organizationId: string, query: SimulationDefaultsQuery) {
    const vehicles = this.db
      .collection('vehicles')
      .filter(
        (vehicle) =>
          vehicle.organizationId === organizationId &&
          vehicle.status !== 'archived',
      );
    const vehicle =
      (query.vehicleId
        ? vehicles.find((item) => item.id === query.vehicleId)
        : undefined) ??
      vehicles.find((item) => item.energySource === 'diesel') ??
      vehicles[0];
    if (!vehicle) throw new NotFoundException('No vehicles available');

    const routes = this.db
      .collection('routes')
      .filter((route) => route.organizationId === organizationId);
    const route =
      (query.routeId
        ? routes.find((item) => item.id === query.routeId)
        : undefined) ??
      routes.find((item) => item.id === 'rte_luanda_huambo') ??
      routes.find((item) => item.source === 'demo') ??
      routes[0];
    if (!route) throw new NotFoundException('No routes available');

    const origin = this.db.findById<Location>('locations', route.originId);
    const destination = this.db.findById<Location>(
      'locations',
      route.destinationId,
    );
    const { diesel, hydrogen } = this.prices(organizationId);
    const isHydrogen = vehicle.energySource === 'hydrogen';
    const cargoWeightT = Math.min(
      query.cargoWeightT ?? 24,
      vehicle.maxPayloadT,
    );
    // Workbook baseline: 210-240 L over 595.3 km => 35.28-40.32 L/100km (loaded). Use 35.3 as planning default.
    const defaultDiesel = 35.3;
    const input: SimulationInput = {
      vehicle: {
        name: `${vehicle.manufacturer} ${vehicle.model}`,
        powertrain: vehicle.energySource,
        payloadCapacityT: vehicle.maxPayloadT,
        gvwT: vehicle.gcwT,
        dieselConsumptionL100km: isHydrogen ? 0 : vehicle.avgConsumption,
        hydrogenConsumptionKg100km: isHydrogen ? vehicle.avgConsumption : 8.0,
        dieselTankL: vehicle.tankUnit === 'L' ? vehicle.tankCapacity : 500,
        hydrogenTankKg: vehicle.tankUnit === 'kg' ? vehicle.tankCapacity : 31.08,
        refuelDurationMin: isHydrogen ? 30 : 25,
        maxRangeKm: round((vehicle.tankCapacity / Math.max(vehicle.avgConsumption, 0.1)) * 100, 0),
        maintenanceCostPerKmAoa: isHydrogen ? 70 : 95,
      },
      cargo: {
        category: 'General cargo',
        weightT: Math.max(0.1, round(cargoWeightT, 1)),
        refrigeration: false,
        loadingHours: 1.5,
        unloadingHours: 1.5,
      },
      route: {
        originName: origin?.name ?? 'Origin',
        destinationName: destination?.name ?? 'Destination',
        distanceKm: route.distanceKm,
        returnJourney: query.returnJourney !== false,
        trips: Math.max(1, Math.round(query.trips ?? 1)),
        routeSource: route.source,
      },
      energy: {
        dieselPriceAoaPerL: diesel?.priceAoaPerUnit ?? 265,
        hydrogenPriceAoaPerKg: hydrogen?.priceAoaPerUnit ?? 6500,
        dieselInitialLevelPct: 100,
        hydrogenInitialLevelPct: 100,
        reservePct: 10,
        dieselTtwKgCo2PerL: this.factor('diesel_ttw', 2.68),
        dieselWtwKgCo2PerL: this.factor('diesel_wtw', 3.24),
        hydrogenWtwKgCo2PerKg: this.factor('hydrogen_green_wtw', 2.4),
        hydrogenPathway: 'green',
        dieselReferenceL100km: defaultDiesel,
      },
      costs: {
        driverCostPerHourAoa: 3500,
        loadingCostPerHourAoa: 4500,
        routeExpensesPerTripAoa: 15000,
        otherCostAoa: 0,
      },
      conditions: {
        roadCondition: 'moderate',
        traffic: 'medium',
        terrain: 'rolling',
        weather: 'clear',
        drivingBehaviour: 'normal',
        maintenanceCondition: 'good',
        averageSpeedKmh: 58,
        restBreakMinutes: 45,
      },
    };
    return {
      vehicleId: vehicle.id,
      routeId: route.id,
      input,
      context: {
        vehicle: vehicle as Vehicle,
        route: route as Route,
        origin,
        destination,
        addresses: {
          origin: origin
            ? `${origin.name}, ${origin.province}`
            : route.originId,
          destination: destination
            ? `${destination.name}, ${destination.province}`
            : route.destinationId,
        },
      },
    };
  }

  drivers(organizationId: string): Driver[] {
    return this.db
      .collection('drivers')
      .filter((driver) => driver.organizationId === organizationId);
  }

  overview(organizationId: string) {
    const counts = {
      vehicles: this.db
        .collection('vehicles')
        .filter(
          (vehicle) =>
            vehicle.organizationId === organizationId &&
            vehicle.status !== 'archived',
        ).length,
      drivers: this.drivers(organizationId).length,
      routes: this.db
        .collection('routes')
        .filter((route) => route.organizationId === organizationId).length,
      trips: this.db
        .collection('trips')
        .filter((trip) => trip.organizationId === organizationId).length,
      simulations: this.db
        .collection('simulations')
        .filter((record) => record.organizationId === organizationId).length,
    };
    const prices = this.prices(organizationId).prices as EnergyPrice[];
    return {
      dataMode: 'synthetic-demo',
      counts,
      prices,
      disclaimer:
        'All operational data is synthetic demonstration data. Proposed and simulated hydrogen stations are planning assumptions, not operational infrastructure.',
    };
  }
}
