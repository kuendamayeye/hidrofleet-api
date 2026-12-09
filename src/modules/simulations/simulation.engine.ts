import {
  CostBreakdown,
  DrivingBehaviour,
  MaintenanceCondition,
  RoadCondition,
  SimulationConditions,
  SimulationInput,
  SimulationResult,
  TerrainProfile,
  TrafficLevel,
  WeatherCondition,
} from '../../common/simulation.types';
import { clamp, round } from '../../common/utils';

export const DIESEL_TTW_KG_PER_L = 2.68;
export const DIESEL_WTW_KG_PER_L = 3.24;
export const DIESEL_KWH_PER_L = 9.96;
export const HYDROGEN_KWH_PER_KG = 33.33;

const ROAD_FACTOR: Record<RoadCondition, number> = {
  good: 1,
  moderate: 1.1,
  poor: 1.25,
};

const ROAD_SPEED_FACTOR: Record<RoadCondition, number> = {
  good: 1,
  moderate: 0.88,
  poor: 0.68,
};

const TRAFFIC_FACTOR: Record<TrafficLevel, number> = {
  low: 0.97,
  medium: 1,
  high: 1.08,
};

const TRAFFIC_SPEED_FACTOR: Record<TrafficLevel, number> = {
  low: 1.08,
  medium: 0.92,
  high: 0.72,
};

const TERRAIN_FACTOR: Record<TerrainProfile, number> = {
  flat: 1,
  rolling: 1.07,
  mountainous: 1.15,
};

const WEATHER_FACTOR: Record<WeatherCondition, number> = {
  clear: 1,
  rain: 1.05,
  heavy_rain: 1.1,
  wind: 1.03,
};

const WEATHER_SPEED_FACTOR: Record<WeatherCondition, number> = {
  clear: 1,
  rain: 0.95,
  heavy_rain: 0.9,
  wind: 0.97,
};

const BEHAVIOUR_FACTOR: Record<DrivingBehaviour, number> = {
  eco: 0.94,
  normal: 1,
  aggressive: 1.08,
};

const MAINTENANCE_FACTOR: Record<MaintenanceCondition, number> = {
  good: 1,
  fair: 1.03,
  poor: 1.08,
};

const HYBRID_DIESEL_SAVING = 0.85;
const REST_INTERVAL_HOURS = 4.5;

export interface ConsumptionBreakdown {
  payload: number;
  road: number;
  traffic: number;
  terrain: number;
  weather: number;
  behaviour: number;
  maintenance: number;
  refrigeration: number;
  hybrid: number;
  total: number;
}

export function payloadMultiplier(
  cargoWeightT: number,
  payloadCapacityT: number,
  sensitivity = 0.25,
): number {
  if (payloadCapacityT <= 0) return 1;
  const loadRatio = clamp(cargoWeightT / payloadCapacityT, 0, 1.2);
  return clamp(1 + sensitivity * (loadRatio - 0.5), 0.8, 1.25);
}

export function consumptionBreakdown(
  input: SimulationInput,
): ConsumptionBreakdown {
  const payload = payloadMultiplier(
    input.cargo.weightT,
    input.vehicle.payloadCapacityT,
  );
  const hybrid = input.vehicle.powertrain === 'hybrid' ? HYBRID_DIESEL_SAVING : 1;
  const road = ROAD_FACTOR[input.conditions.roadCondition];
  const traffic = TRAFFIC_FACTOR[input.conditions.traffic];
  const terrain = TERRAIN_FACTOR[input.conditions.terrain];
  const weather = WEATHER_FACTOR[input.conditions.weather];
  const behaviour = BEHAVIOUR_FACTOR[input.conditions.drivingBehaviour];
  const maintenance = MAINTENANCE_FACTOR[input.conditions.maintenanceCondition];
  const refrigeration = input.cargo.refrigeration ? 1.03 : 1;
  return {
    payload,
    road,
    traffic,
    terrain,
    weather,
    behaviour,
    maintenance,
    refrigeration,
    hybrid,
    total:
      payload *
      hybrid *
      road *
      traffic *
      terrain *
      weather *
      behaviour *
      maintenance *
      refrigeration,
  };
}

export function effectiveSpeed(input: SimulationInput): number {
  const speed =
    input.conditions.averageSpeedKmh *
    ROAD_SPEED_FACTOR[input.conditions.roadCondition] *
    TRAFFIC_SPEED_FACTOR[input.conditions.traffic] *
    WEATHER_SPEED_FACTOR[input.conditions.weather];
  return clamp(round(speed, 1), 15, 95);
}

interface FuelStopSimulation {
  stops: number;
  remaining: number;
  reserveLevel: number;
  tankCapacity: number;
}

/**
 * Walks a single leg kilometre by kilometre, refuelling to full whenever the
 * reserve threshold is reached. Transparent and deterministic for the demo.
 */
export function simulateFuelStops(
  distanceKm: number,
  tankCapacity: number,
  consumptionPer100Km: number,
  initialLevelPct: number,
  reservePct: number,
): FuelStopSimulation {
  if (
    distanceKm <= 0 ||
    tankCapacity <= 0 ||
    consumptionPer100Km <= 0
  ) {
    return {
      stops: 0,
      remaining: round(Math.max(0, (tankCapacity * initialLevelPct) / 100), 2),
      reserveLevel: round((tankCapacity * reservePct) / 100, 2),
      tankCapacity,
    };
  }
  const reserveLevel = (tankCapacity * reservePct) / 100;
  let level = (tankCapacity * Math.max(0, Math.min(100, initialLevelPct))) / 100;
  let stops = 0;
  // A top-up at the origin is required when the start level is below reserve.
  if (level < reserveLevel) {
    stops += 1;
    level = tankCapacity;
  }
  const consumptionPerKm = consumptionPer100Km / 100;
  for (let km = 1; km <= Math.ceil(distanceKm); km++) {
    level -= consumptionPerKm;
    if (level < reserveLevel && km < Math.ceil(distanceKm)) {
      stops += 1;
      level = tankCapacity;
    }
  }
  return {
    stops,
    remaining: round(Math.max(0, level), 2),
    reserveLevel: round(reserveLevel, 2),
    tankCapacity,
  };
}

function buildCosts(
  input: SimulationInput,
  legs: number,
  totalDistance: number,
  totalJourneyHours: number,
  energyCost: number,
): CostBreakdown {
  const tripsAndLegs = input.route.trips * legs;
  const driver = totalJourneyHours * input.costs.driverCostPerHourAoa;
  const maintenance =
    totalDistance * input.vehicle.maintenanceCostPerKmAoa;
  const routeExpenses = input.costs.routeExpensesPerTripAoa * tripsAndLegs;
  const loading =
    (input.cargo.loadingHours + input.cargo.unloadingHours) *
    input.costs.loadingCostPerHourAoa *
    tripsAndLegs;
  const other = input.costs.otherCostAoa;
  return {
    energy: round(energyCost, 0),
    driver: round(driver, 0),
    maintenance: round(maintenance, 0),
    routeExpenses: round(routeExpenses, 0),
    loading: round(loading, 0),
    other: round(other, 0),
    total: round(
      energyCost + driver + maintenance + routeExpenses + loading + other,
      0,
    ),
  };
}

export function calculateSimulation(input: SimulationInput): SimulationResult {
  const { vehicle, cargo, route, energy, conditions } = input;
  const powertrain = vehicle.powertrain;
  const isHydrogen = powertrain === 'hydrogen';
  const isHybrid = powertrain === 'hybrid';
  const energyType: 'diesel' | 'hydrogen' = isHydrogen ? 'hydrogen' : 'diesel';

  const legs = route.returnJourney ? 2 : 1;
  const distancePerLeg = Math.max(0, route.distanceKm);
  const distancePerTrip = distancePerLeg * legs;
  const totalDistance = distancePerTrip * Math.max(1, route.trips);
  const multiplier = consumptionBreakdown(input);

  const baseDiesel = isHydrogen ? 0 : vehicle.dieselConsumptionL100km;
  const baseHydrogen = isHydrogen ? vehicle.hydrogenConsumptionKg100km : 0;
  const dieselPer100km = baseDiesel * multiplier.total;
  const hydrogenPer100km = baseHydrogen * multiplier.total;

  const dieselPerLeg = (distancePerLeg * dieselPer100km) / 100;
  const hydrogenPerLeg = (distancePerLeg * hydrogenPer100km) / 100;
  const dieselConsumed = dieselPerLeg * legs * route.trips;
  const hydrogenConsumed = hydrogenPerLeg * legs * route.trips;

  const tankCapacity = isHydrogen
    ? vehicle.hydrogenTankKg
    : vehicle.dieselTankL;
  const tankUnit: 'L' | 'kg' = isHydrogen ? 'kg' : 'L';
  const consumptionPerLeg = isHydrogen ? hydrogenPerLeg : dieselPerLeg;
  const initialLevelPct = isHydrogen
    ? energy.hydrogenInitialLevelPct
    : energy.dieselInitialLevelPct;
  const consumptionPer100Leg = isHydrogen
    ? hydrogenPer100km
    : dieselPer100km;

  const stopSim = simulateFuelStops(
    distancePerLeg,
    tankCapacity,
    consumptionPer100Leg,
    100,
    energy.reservePct,
  );
  // The stop count is based on a full tank departure; the user-configured
  // initial level affects the remaining fuel and the origin top-up warning.
  const actualInitialStop = simulateFuelStops(
    distancePerLeg,
    tankCapacity,
    consumptionPer100Leg,
    initialLevelPct,
    energy.reservePct,
  );
  const refuelStopsPerLeg = actualInitialStop.stops;
  const remainingAtDestination = actualInitialStop.remaining;
  const rangeKm = consumptionPer100Leg > 0
    ? (tankCapacity / consumptionPer100Leg) * 100
    : 0;
  const usableRangeKm = rangeKm * (1 - energy.reservePct / 100);
  const minRequiredRange = distancePerLeg;

  const speed = effectiveSpeed(input);
  const drivingHoursPerLeg = speed > 0 ? distancePerLeg / speed : 0;
  const restHoursPerLeg =
    Math.floor(drivingHoursPerLeg / REST_INTERVAL_HOURS) *
    (conditions.restBreakMinutes / 60);
  const refuelHoursPerLeg =
    (refuelStopsPerLeg * vehicle.refuelDurationMin) / 60;
  const loadingHoursPerLeg = cargo.loadingHours + cargo.unloadingHours;
  const journeyHoursPerLeg =
    drivingHoursPerLeg +
    restHoursPerLeg +
    refuelHoursPerLeg +
    loadingHoursPerLeg;

  const totalDrivingHours = drivingHoursPerLeg * legs * route.trips;
  const totalJourneyHours = journeyHoursPerLeg * legs * route.trips;

  const energyCost =
    dieselConsumed * energy.dieselPriceAoaPerL +
    hydrogenConsumed * energy.hydrogenPriceAoaPerKg;
  const costs = buildCosts(
    input,
    legs,
    totalDistance,
    totalJourneyHours,
    energyCost,
  );

  const ttwKgCo2 =
    dieselConsumed * energy.dieselTtwKgCo2PerL +
    hydrogenConsumed * 0; // tank-to-wheel hydrogen fuel cell emissions
  const wtwKgCo2 =
    dieselConsumed * energy.dieselWtwKgCo2PerL +
    hydrogenConsumed * energy.hydrogenWtwKgCo2PerKg;

  const referenceDieselPer100 =
    energy.dieselReferenceL100km > 0
      ? energy.dieselReferenceL100km
      : dieselPer100km;
  const baselineDieselL = (totalDistance * referenceDieselPer100) / 100;
  const baselineTtw = baselineDieselL * energy.dieselTtwKgCo2PerL;
  const baselineWtw = baselineDieselL * energy.dieselWtwKgCo2PerL;

  const tonnesMoved = Math.max(cargo.weightT, 0) * route.trips * legs;
  const tonneKm = tonnesMoved * distancePerLeg;
  const energyKwh =
    dieselConsumed * DIESEL_KWH_PER_L +
    hydrogenConsumed * HYDROGEN_KWH_PER_KG;

  const requiresRefuel = refuelStopsPerLeg > 0;
  const rangeFeasible = minRequiredRange <= usableRangeKm;
  const withinPayload = cargo.weightT <= vehicle.payloadCapacityT;
  const payloadUtilisationPct =
    vehicle.payloadCapacityT > 0
      ? (cargo.weightT / vehicle.payloadCapacityT) * 100
      : 0;

  const warnings: string[] = [];
  if (!withinPayload) {
    warnings.push(
      `Cargo (${cargo.weightT} t) exceeds the vehicle payload capacity (${vehicle.payloadCapacityT} t).`,
    );
  }
  if (!rangeFeasible) {
    warnings.push(
      isHydrogen
        ? `The leg distance (${round(distancePerLeg, 1)} km) exceeds usable hydrogen range (${round(usableRangeKm, 0)} km). En-route hydrogen refuelling is required.`
        : `The leg distance exceeds usable diesel range (${round(usableRangeKm, 0)} km). Refuelling is required en route.`,
    );
  }
  if (isHydrogen && requiresRefuel) {
    warnings.push(
      'Hydrogen refuelling is required en route. Confirm station availability in the Infrastructure module — proposed and simulated stations are not operational.',
    );
  }
  if (initialLevelPct < energy.reservePct) {
    warnings.push(
      `Initial ${isHydrogen ? 'hydrogen' : 'diesel'} level is below the configured reserve (${energy.reservePct}%). A top-up is assumed at the origin.`,
    );
  }
  if (isHybrid) {
    warnings.push(
      'Hybrid powertrain modelled as a diesel-electric articulated truck with a 15% fuel saving. It is not a hydrogen configuration.',
    );
  }
  if (route.routeSource === 'estimated') {
    warnings.push(
      'Route distance is a labelled geodesic estimate because no road routing service was configured for this origin–destination pair.',
    );
  }
  if (route.routeSource === 'demo') {
    warnings.push(
      'Road geometry uses the demo Luanda–Huambo OSRM corridor. Truck duration is simulated, not a verified operator average.',
    );
  }

  const assumptions: { label: string; value: string; note?: string }[] = [
    {
      label: 'Base consumption',
      value: isHydrogen
        ? `${vehicle.hydrogenConsumptionKg100km} kg/100 km at 50% payload`
        : `${vehicle.dieselConsumptionL100km} L/100 km at 50% payload`,
      note: 'Configurable rate; results are estimates, not certified cycle values.',
    },
    {
      label: 'Payload multiplier',
      value: `×${round(multiplier.payload, 3)}`,
      note: `${cargo.weightT} t on a ${vehicle.payloadCapacityT} t payload capacity.`,
    },
    {
      label: 'Conditions multiplier',
      value: `×${round(multiplier.total / multiplier.payload, 3)}`,
      note: `Road ${conditions.roadCondition}, traffic ${conditions.traffic}, terrain ${conditions.terrain}, weather ${conditions.weather.replace('_', ' ')}, driving ${conditions.drivingBehaviour}.`,
    },
    {
      label: 'Effective speed',
      value: `${speed} km/h`,
      note: `Configured average ${conditions.averageSpeedKmh} km/h adjusted for road, traffic and weather.`,
    },
    {
      label: 'Rest breaks',
      value: `${conditions.restBreakMinutes} min every ${REST_INTERVAL_HOURS} h`,
    },
    {
      label: 'Refuelling duration',
      value: `${vehicle.refuelDurationMin} min per stop`,
    },
    ...(isHydrogen
      ? [
          { label: 'Electrolysis energy (planning)', value: `50–55 kWh/kg H₂ (system, excl. compression)`, note: 'Shahbaz working estimate; 15–20 L raw water/kg H₂ incl. purification/cooling.' },
          { label: 'Compression/pre-cooling (planning)', value: `~3.5 kWh/kg compression + ~1.0 kWh/kg pre-cooling`, note: 'Ambient/pipeline to 350–700 bar; pre-cool to -40°C (T40). Not added to vehicle tank energy.' },
          { label: 'Workbook baseline (595.3 km, 8 kg/100 km)', value: `47.624 kg H₂; min top-up 16.544 kg (31.08 kg tank, 0 reserve)`, note: 'Quibala split 332+269 km (601 km): 26.56 kg leg 1, 4.52 kg arrival, 21.52 kg leg 2, refill 17.0–20.0 kg depending on reserve.' },
        ]
      : [
          { label: 'Diesel reference (workbook)', value: `210–240 L per loaded 595.3 km trip`, note: 'Kuenda estimate; scales with distance. Actual payload/consumption pending confirmation.' },
        ]),
    {
      label: 'Diesel price',
      value: `${energy.dieselPriceAoaPerL.toLocaleString('en-US')} AOA/L`,
      note: 'Synthetic demonstration price.',
    },
    {
      label: 'Hydrogen price',
      value: `${energy.hydrogenPriceAoaPerKg.toLocaleString('en-US')} AOA/kg`,
      note: 'Assumption. Hydrogen is priced per kilogram, never per litre.',
    },
    {
      label: 'Diesel emissions',
      value: `${energy.dieselTtwKgCo2PerL} kg CO₂/L TTW · ${energy.dieselWtwKgCo2PerL} kg CO₂e/L WTW`,
    },
    {
      label: 'Hydrogen pathway',
      value: `${energy.hydrogenPathway} · ${energy.hydrogenWtwKgCo2PerKg} kg CO₂e/kg WTW`,
      note: 'Hydrogen fuel-cell vehicles are zero tank-to-wheel CO₂ but not zero lifecycle emissions.',
    },
    {
      label: 'Diesel reference for avoided emissions',
      value: `${referenceDieselPer100} L/100 km`,
    },
    {
      label: 'Route source',
      value: route.routeSource,
    },
  ];

  return {
    powertrain,
    transport: {
      distancePerTripKm: round(distancePerTrip, 1),
      totalDistanceKm: round(totalDistance, 1),
      drivingHoursPerTrip: round(drivingHoursPerLeg * legs, 2),
      totalDrivingHours: round(totalDrivingHours, 2),
      restHoursPerTrip: round(restHoursPerLeg * legs, 2),
      refuelStopsPerTrip: refuelStopsPerLeg * legs,
      refuelHoursPerTrip: round(refuelHoursPerLeg * legs, 2),
      loadingHoursPerTrip: round(loadingHoursPerLeg * legs, 2),
      journeyHoursPerTrip: round(journeyHoursPerLeg * legs, 2),
      totalJourneyHours: round(totalJourneyHours, 2),
      averageSpeedKmh: conditions.averageSpeedKmh,
      effectiveSpeedKmh: speed,
      trips: route.trips,
      cargoWeightT: cargo.weightT,
      tonneKm: round(tonneKm, 0),
    },
    energy: {
      type: energyType,
      dieselConsumedL: round(dieselConsumed, 1),
      hydrogenConsumedKg: round(hydrogenConsumed, 1),
      energyConsumedKwh: round(energyKwh, 0),
      dieselPer100km: round(dieselPer100km, 2),
      hydrogenPer100km: round(hydrogenPer100km, 2),
      consumptionPerKm: round(
        (isHydrogen ? hydrogenConsumed : dieselConsumed) / Math.max(totalDistance, 1),
        4,
      ),
      consumptionPerTonneKm: round(
        (isHydrogen ? hydrogenConsumed : dieselConsumed) /
          Math.max(tonneKm, 1),
        5,
      ),
      remainingAtDestination,
      remainingUnit: tankUnit,
      tankCapacity,
      tankUnit,
      rangeKm: round(rangeKm, 0),
      refuelStopsTotal: refuelStopsPerLeg * legs * route.trips,
      refuelsRequiredTotal: Math.max(0, actualInitialStop.stops * legs * route.trips),
      initialLevelPct,
      reservePct: energy.reservePct,
    },
    financial: {
      ...costs,
      energyCost: costs.energy,
      costPerKm: round(costs.total / Math.max(totalDistance, 1), 0),
      costPerTonne: round(costs.total / Math.max(tonnesMoved, 1), 0),
      costPerTonneKm: round(costs.total / Math.max(tonneKm, 1), 2),
    },
    environmental: {
      ttwKgCo2: round(ttwKgCo2, 1),
      wtwKgCo2: round(wtwKgCo2, 1),
      ttwPerKmKg: round(ttwKgCo2 / Math.max(totalDistance, 1), 3),
      wtwPerKmKg: round(wtwKgCo2 / Math.max(totalDistance, 1), 3),
      ttwPerTonneKg: round(ttwKgCo2 / Math.max(tonnesMoved, 1), 2),
      baselineDieselL: round(baselineDieselL, 1),
      avoidedTtwKg: round(Math.max(0, baselineTtw - ttwKgCo2), 1),
      avoidedWtwKg: round(Math.max(0, baselineWtw - wtwKgCo2), 1),
      hydrogenPathway: energy.hydrogenPathway,
    },
    feasibility: {
      withinPayload,
      payloadUtilisationPct: round(payloadUtilisationPct, 1),
      rangeFeasible,
      requiresRefuel,
      rangeWarning: rangeFeasible
        ? undefined
        : `Usable range ${round(usableRangeKm, 0)} km is shorter than the ${round(distancePerLeg, 0)} km leg.`,
      reserveWarning:
        remainingAtDestination <= actualInitialStop.reserveLevel
          ? 'Vehicle arrives at or below the configured reserve level.'
          : undefined,
    },
    assumptions,
    warnings,
  };
}
