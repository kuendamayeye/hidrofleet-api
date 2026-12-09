import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  DrivingBehaviour,
  MaintenanceCondition,
  Powertrain,
  RoadCondition,
  SimulationInput,
  SimulationResult,
  TerrainProfile,
  TrafficLevel,
  WeatherCondition,
} from '../../common/simulation.types';
import {
  AuthUser,
  SavedScenario,
  SimulationRecord,
} from '../../common/types';
import { newId, nowIso, round } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';
import {
  calculateFleetComparison,
  calculateTransitionPlan,
  FleetComparisonInput,
  TransitionInput,
} from './fleet.engine';
import { calculateSimulation } from './simulation.engine';
import {
  CreateScenarioDto,
  CalculateSimulationDto,
  SaveSimulationDto,
} from './simulations.dto';

const POWERTRAINS: Powertrain[] = ['diesel', 'hydrogen', 'hybrid'];
const ROAD: RoadCondition[] = ['good', 'moderate', 'poor'];
const TRAFFIC: TrafficLevel[] = ['low', 'medium', 'high'];
const TERRAIN: TerrainProfile[] = ['flat', 'rolling', 'mountainous'];
const WEATHER: WeatherCondition[] = ['clear', 'rain', 'heavy_rain', 'wind'];
const BEHAVIOUR: DrivingBehaviour[] = ['eco', 'normal', 'aggressive'];
const MAINTENANCE: MaintenanceCondition[] = ['good', 'fair', 'poor'];

function number(value: unknown, fallback: number, min = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

function oneOf<T extends string>(allowed: T[], value: unknown, fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

@Injectable()
export class SimulationsService {
  constructor(private readonly db: DatabaseService) {}

  private defaults(organizationId: string) {
    const diesel = this.db
      .collection('energyPrices')
      .find(
        (price) =>
          price.organizationId === organizationId &&
          price.energyType === 'diesel',
      );
    const hydrogen = this.db
      .collection('energyPrices')
      .find(
        (price) =>
          price.organizationId === organizationId &&
          price.energyType === 'hydrogen',
      );
    const factor = (fuelType: string, fallback: number) =>
      this.db
        .collection('emissionFactors')
        .find((item) => item.fuelType === fuelType)?.factorKgCo2ePerUnit ??
      fallback;
    return {
      dieselPriceAoaPerL: diesel?.priceAoaPerUnit ?? 265,
      hydrogenPriceAoaPerKg: hydrogen?.priceAoaPerUnit ?? 6500,
      dieselTtwKgCo2PerL: factor('diesel_ttw', 2.68),
      dieselWtwKgCo2PerL: factor('diesel_wtw', 3.24),
      hydrogenWtwKgCo2PerKg: factor('hydrogen_green_wtw', 2.4),
    };
  }

  /** Fills missing fields and rejects nonsense values before calculating. */
  normalise(raw: unknown, organizationId: string): SimulationInput {
    if (!raw || typeof raw !== 'object') {
      throw new BadRequestException('Simulation input is required');
    }
    const source = raw as SimulationInput;
    const vehicle = source.vehicle ?? ({} as SimulationInput['vehicle']);
    const cargo = source.cargo ?? ({} as SimulationInput['cargo']);
    const route = source.route ?? ({} as SimulationInput['route']);
    const energy = source.energy ?? ({} as SimulationInput['energy']);
    const costs = source.costs ?? ({} as SimulationInput['costs']);
    const conditions = source.conditions ?? ({} as SimulationInput['conditions']);
    const defaults = this.defaults(organizationId);

    const powertrain = oneOf(POWERTRAINS, vehicle.powertrain, 'diesel');
    const payloadCapacityT = number(vehicle.payloadCapacityT, 30, 0.1);
    const dieselConsumptionL100km =
      powertrain === 'hydrogen'
        ? 0
        : number(vehicle.dieselConsumptionL100km, 33);
    const hydrogenConsumptionKg100km =
      powertrain === 'hydrogen'
        ? number(vehicle.hydrogenConsumptionKg100km, 8.0)
        : 0;

    if (dieselConsumptionL100km <= 0 && hydrogenConsumptionKg100km <= 0) {
      throw new BadRequestException(
        'The selected vehicle must have a positive consumption rate',
      );
    }

    const distanceKm = number(route.distanceKm, 0);
    if (distanceKm <= 0) {
      throw new BadRequestException('Route distance must be greater than zero');
    }

    const hydrogenPathway = oneOf(
      ['green', 'blue', 'grey'] as const,
      energy.hydrogenPathway,
      'green',
    );
    const pathwayFactor =
      hydrogenPathway === 'blue'
        ? 5.5
        : hydrogenPathway === 'grey'
          ? 12
          : defaults.hydrogenWtwKgCo2PerKg;

    const normalised: SimulationInput = {
      vehicle: {
        name: String(vehicle.name ?? 'Heavy-duty truck'),
        powertrain,
        payloadCapacityT,
        gvwT: number(vehicle.gvwT, payloadCapacityT + 20),
        dieselConsumptionL100km,
        hydrogenConsumptionKg100km,
        dieselTankL: number(vehicle.dieselTankL, 500),
        hydrogenTankKg: number(vehicle.hydrogenTankKg, 31.08),
        refuelDurationMin: number(vehicle.refuelDurationMin, 30),
        maxRangeKm: number(vehicle.maxRangeKm, 400),
        maintenanceCostPerKmAoa: number(vehicle.maintenanceCostPerKmAoa, 85),
      },
      cargo: {
        category: String(cargo.category ?? 'General cargo'),
        weightT: number(cargo.weightT, 0, 0.1),
        refrigeration: cargo.refrigeration === true,
        loadingHours: number(cargo.loadingHours, 1.5),
        unloadingHours: number(cargo.unloadingHours, 1.5),
      },
      route: {
        originName: String(route.originName ?? 'Origin'),
        destinationName: String(route.destinationName ?? 'Destination'),
        distanceKm,
        returnJourney: route.returnJourney !== false,
        trips: Math.max(1, Math.round(number(route.trips, 1, 1))),
        routeSource: oneOf(
          ['osrm', 'demo', 'estimated', 'manual'] as const,
          route.routeSource,
          'estimated',
        ),
      },
      energy: {
        dieselPriceAoaPerL: number(
          energy.dieselPriceAoaPerL,
          defaults.dieselPriceAoaPerL,
        ),
        hydrogenPriceAoaPerKg: number(
          energy.hydrogenPriceAoaPerKg,
          defaults.hydrogenPriceAoaPerKg,
        ),
        dieselInitialLevelPct: number(energy.dieselInitialLevelPct, 100),
        hydrogenInitialLevelPct: number(energy.hydrogenInitialLevelPct, 100),
        reservePct: number(energy.reservePct, 10),
        dieselTtwKgCo2PerL: number(
          energy.dieselTtwKgCo2PerL,
          defaults.dieselTtwKgCo2PerL,
        ),
        dieselWtwKgCo2PerL: number(
          energy.dieselWtwKgCo2PerL,
          defaults.dieselWtwKgCo2PerL,
        ),
        hydrogenWtwKgCo2PerKg: number(
          energy.hydrogenWtwKgCo2PerKg,
          pathwayFactor,
        ),
        hydrogenPathway,
        dieselReferenceL100km: number(
          energy.dieselReferenceL100km,
          dieselConsumptionL100km || 35.3,
        ),
      },
      costs: {
        driverCostPerHourAoa: number(costs.driverCostPerHourAoa, 3500),
        loadingCostPerHourAoa: number(costs.loadingCostPerHourAoa, 4500),
        routeExpensesPerTripAoa: number(costs.routeExpensesPerTripAoa, 15000),
        otherCostAoa: number(costs.otherCostAoa, 0),
      },
      conditions: {
        roadCondition: oneOf(ROAD, conditions.roadCondition, 'moderate'),
        traffic: oneOf(TRAFFIC, conditions.traffic, 'medium'),
        terrain: oneOf(TERRAIN, conditions.terrain, 'rolling'),
        weather: oneOf(WEATHER, conditions.weather, 'clear'),
        drivingBehaviour: oneOf(BEHAVIOUR, conditions.drivingBehaviour, 'normal'),
        maintenanceCondition: oneOf(
          MAINTENANCE,
          conditions.maintenanceCondition,
          'good',
        ),
        averageSpeedKmh: number(conditions.averageSpeedKmh, 58, 10),
        restBreakMinutes: number(conditions.restBreakMinutes, 45),
      },
    };
    return normalised;
  }

  calculate(dto: CalculateSimulationDto, organizationId: string) {
    const input = this.normalise(dto.input, organizationId);
    return { input, result: calculateSimulation(input) };
  }

  calculateResult(input: SimulationInput): SimulationResult {
    return calculateSimulation(input);
  }

  list(organizationId: string, query: { search?: string; tag?: string } = {}) {
    const search = query.search?.toLowerCase().trim();
    return this.db
      .collection('simulations')
      .filter((record) => record.organizationId === organizationId)
      .filter((record) => (query.tag ? record.tags.includes(query.tag) : true))
      .filter((record) =>
        search
          ? `${record.name} ${record.description ?? ''} ${record.tags.join(' ')}`
              .toLowerCase()
              .includes(search)
          : true,
      )
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
      .map((record) => ({
        ...record,
        result: {
          ...record.result,
          energy: {
            ...record.result.energy,
            dieselConsumedL: round(record.result.energy.dieselConsumedL, 1),
          },
        },
      }));
  }

  detail(organizationId: string, id: string) {
    const record = this.db.findById<SimulationRecord>('simulations', id);
    if (!record || record.organizationId !== organizationId) {
      throw new NotFoundException('Simulation not found');
    }
    return record;
  }

  save(dto: SaveSimulationDto, user: AuthUser) {
    const input = this.normalise(dto.input, user.organizationId);
    const result = calculateSimulation(input);
    const record: SimulationRecord = {
      id: newId('sim'),
      organizationId: user.organizationId,
      name: dto.name.trim(),
      description: dto.description?.trim(),
      createdBy: user.id,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      input,
      result,
      tags: (dto.tags ?? []).map((tag) => tag.trim()).filter(Boolean),
    };
    this.db.insert('simulations', record);
    this.db.audit(user, 'create', 'simulation', record.id);
    return record;
  }

  remove(organizationId: string, id: string, user: AuthUser) {
    const record = this.db.findById<SimulationRecord>('simulations', id);
    if (!record || record.organizationId !== organizationId) {
      throw new NotFoundException('Simulation not found');
    }
    this.db.remove('simulations', id);
    this.db.audit(user, 'delete', 'simulation', id);
    return { message: 'Simulation deleted' };
  }

  scenarios(organizationId: string) {
    return this.db
      .collection('scenarios')
      .filter((scenario) => scenario.organizationId === organizationId)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
  }

  createScenario(dto: CreateScenarioDto, user: AuthUser) {
    if (dto.kind === 'fleet_comparison') {
      const input = dto.inputs as unknown as Partial<FleetComparisonInput>;
      const full: FleetComparisonInput = {
        fleetSize: number(input.fleetSize, 18),
        tripsPerWeek: number(input.tripsPerWeek, 3),
        distanceKm: number(input.distanceKm, 604.8),
        returnJourney: input.returnJourney !== false,
        cargoWeightT: number(input.cargoWeightT, 30),
        workingWeeksPerYear: number(input.workingWeeksPerYear, 48),
        dieselConsumptionL100km: number(input.dieselConsumptionL100km, 34.5),
        hydrogenConsumptionKg100km: number(
          input.hydrogenConsumptionKg100km,
          7.5,
        ),
        dieselPriceAoaPerL: number(input.dieselPriceAoaPerL, 265),
        hydrogenPriceAoaPerKg: number(input.hydrogenPriceAoaPerKg, 6500),
        dieselMaintenanceAoaPerKm: number(
          input.dieselMaintenanceAoaPerKm,
          95,
        ),
        hydrogenMaintenanceAoaPerKm: number(
          input.hydrogenMaintenanceAoaPerKm,
          70,
        ),
        dieselTtwKgPerL: number(input.dieselTtwKgPerL, 2.68),
        dieselWtwKgPerL: number(input.dieselWtwKgPerL, 3.24),
        hydrogenWtwKgPerKg: number(input.hydrogenWtwKgPerKg, 2.4),
        stationDailyCapacityKg: number(input.stationDailyCapacityKg, 400),
        truckRangeKm: number(input.truckRangeKm, 500),
        adoptionRatesPct: input.adoptionRatesPct ?? [0, 30, 50, 100],
      };
      return this.persistScenario(
        dto.name,
        'fleet_comparison',
        full as unknown as Record<string, unknown>,
        calculateFleetComparison(full) as unknown as Record<string, unknown>,
        user,
      );
    }

    const input = dto.inputs as unknown as Partial<TransitionInput>;
    const full: TransitionInput = {
      fleetSize: number(input.fleetSize, 18),
      targetAdoptionPct: number(input.targetAdoptionPct, 50),
      annualKmPerVehicle: number(input.annualKmPerVehicle, 120000),
      dieselConsumptionL100km: number(input.dieselConsumptionL100km, 34.5),
      hydrogenConsumptionKg100km: number(
        input.hydrogenConsumptionKg100km,
        7.5,
      ),
      dieselPriceAoaPerL: number(input.dieselPriceAoaPerL, 265),
      hydrogenPriceAoaPerKg: number(input.hydrogenPriceAoaPerKg, 6500),
      dieselTruckCostAoa: number(input.dieselTruckCostAoa, 185_000_000),
      hydrogenTruckCostAoa: number(input.hydrogenTruckCostAoa, 320_000_000),
      stationCapexAoa: number(input.stationCapexAoa, 550_000_000),
      stationDailyCapacityKg: number(input.stationDailyCapacityKg, 400),
      years: number(input.years, 5),
      rampYears: number(input.rampYears, 3),
      dieselMaintenanceAoaPerKm: number(input.dieselMaintenanceAoaPerKm, 95),
      hydrogenMaintenanceAoaPerKm: number(
        input.hydrogenMaintenanceAoaPerKm,
        70,
      ),
      dieselTtwKgPerL: number(input.dieselTtwKgPerL, 2.68),
      dieselWtwKgPerL: number(input.dieselWtwKgPerL, 3.24),
      hydrogenWtwKgPerKg: number(input.hydrogenWtwKgPerKg, 2.4),
    };
    return this.persistScenario(
      dto.name,
      'transition_plan',
      full as unknown as Record<string, unknown>,
      calculateTransitionPlan(full) as unknown as Record<string, unknown>,
      user,
    );
  }

  private persistScenario(
    name: string,
    kind: SavedScenario['kind'],
    inputs: Record<string, unknown>,
    result: Record<string, unknown>,
    user: AuthUser,
  ) {
    const scenario: SavedScenario = {
      id: newId('scn'),
      organizationId: user.organizationId,
      name: name.trim(),
      kind,
      inputs,
      result,
      createdBy: user.id,
      createdAt: nowIso(),
    };
    this.db.insert('scenarios', scenario);
    this.db.audit(user, 'create', 'scenario', scenario.id);
    return scenario;
  }

  removeScenario(organizationId: string, id: string, user: AuthUser) {
    const scenario = this.db.findById<SavedScenario>('scenarios', id);
    if (!scenario || scenario.organizationId !== organizationId) {
      throw new NotFoundException('Scenario not found');
    }
    this.db.remove('scenarios', id);
    this.db.audit(user, 'delete', 'scenario', id);
    return { message: 'Scenario deleted' };
  }
}
