export type Powertrain = 'diesel' | 'hydrogen' | 'hybrid';
export type RoadCondition = 'good' | 'moderate' | 'poor';
export type TrafficLevel = 'low' | 'medium' | 'high';
export type TerrainProfile = 'flat' | 'rolling' | 'mountainous';
export type WeatherCondition = 'clear' | 'rain' | 'heavy_rain' | 'wind';
export type DrivingBehaviour = 'eco' | 'normal' | 'aggressive';
export type MaintenanceCondition = 'good' | 'fair' | 'poor';

export interface SimulationVehicle {
  name: string;
  powertrain: Powertrain;
  payloadCapacityT: number;
  gvwT: number;
  /** Baseline diesel consumption at 50% payload, L/100 km. 0 for pure hydrogen. */
  dieselConsumptionL100km: number;
  /** Baseline hydrogen consumption at 50% payload, kg/100 km. 0 for diesel. */
  hydrogenConsumptionKg100km: number;
  dieselTankL: number;
  hydrogenTankKg: number;
  refuelDurationMin: number;
  maxRangeKm: number;
  maintenanceCostPerKmAoa: number;
}

export interface SimulationCargo {
  category: string;
  weightT: number;
  refrigeration: boolean;
  loadingHours: number;
  unloadingHours: number;
}

export interface SimulationRoute {
  originName: string;
  destinationName: string;
  distanceKm: number;
  returnJourney: boolean;
  trips: number;
  routeSource: 'osrm' | 'demo' | 'estimated' | 'manual';
}

export interface SimulationEnergy {
  dieselPriceAoaPerL: number;
  hydrogenPriceAoaPerKg: number;
  dieselInitialLevelPct: number;
  hydrogenInitialLevelPct: number;
  reservePct: number;
  dieselTtwKgCo2PerL: number;
  dieselWtwKgCo2PerL: number;
  hydrogenWtwKgCo2PerKg: number;
  hydrogenPathway: 'green' | 'blue' | 'grey';
  /** Diesel reference consumption for avoided-emissions baselines, L/100 km. */
  dieselReferenceL100km: number;
}

export interface SimulationCosts {
  driverCostPerHourAoa: number;
  loadingCostPerHourAoa: number;
  routeExpensesPerTripAoa: number;
  otherCostAoa: number;
}

export interface SimulationConditions {
  roadCondition: RoadCondition;
  traffic: TrafficLevel;
  terrain: TerrainProfile;
  weather: WeatherCondition;
  drivingBehaviour: DrivingBehaviour;
  maintenanceCondition: MaintenanceCondition;
  averageSpeedKmh: number;
  /** Rest break duration taken after every 4.5 hours of driving. */
  restBreakMinutes: number;
}

export interface SimulationInput {
  vehicle: SimulationVehicle;
  cargo: SimulationCargo;
  route: SimulationRoute;
  energy: SimulationEnergy;
  costs: SimulationCosts;
  conditions: SimulationConditions;
}

export interface CostBreakdown {
  energy: number;
  driver: number;
  maintenance: number;
  routeExpenses: number;
  loading: number;
  other: number;
  total: number;
}

export interface SimulationResult {
  powertrain: Powertrain;
  transport: {
    distancePerTripKm: number;
    totalDistanceKm: number;
    drivingHoursPerTrip: number;
    totalDrivingHours: number;
    restHoursPerTrip: number;
    refuelStopsPerTrip: number;
    refuelHoursPerTrip: number;
    loadingHoursPerTrip: number;
    journeyHoursPerTrip: number;
    totalJourneyHours: number;
    averageSpeedKmh: number;
    effectiveSpeedKmh: number;
    trips: number;
    cargoWeightT: number;
    tonneKm: number;
  };
  energy: {
    type: 'diesel' | 'hydrogen';
    dieselConsumedL: number;
    hydrogenConsumedKg: number;
    energyConsumedKwh: number;
    dieselPer100km: number;
    hydrogenPer100km: number;
    consumptionPerKm: number;
    consumptionPerTonneKm: number;
    remainingAtDestination: number;
    remainingUnit: 'L' | 'kg';
    tankCapacity: number;
    tankUnit: 'L' | 'kg';
    rangeKm: number;
    refuelStopsTotal: number;
    refuelsRequiredTotal: number;
    initialLevelPct: number;
    reservePct: number;
    electrolysisKwhLow?: number;
    electrolysisKwhHigh?: number;
    compressionKwh?: number;
  };
  financial: CostBreakdown & {
    energyCost: number;
    costPerKm: number;
    costPerTonne: number;
    costPerTonneKm: number;
    revenuePerTonneKmAoa?: number;
  };
  environmental: {
    ttwKgCo2: number;
    wtwKgCo2: number;
    ttwPerKmKg: number;
    wtwPerKmKg: number;
    ttwPerTonneKg: number;
    baselineDieselL: number;
    avoidedTtwKg: number;
    avoidedWtwKg: number;
    hydrogenPathway: 'green' | 'blue' | 'grey';
  };
  feasibility: {
    withinPayload: boolean;
    payloadUtilisationPct: number;
    rangeFeasible: boolean;
    requiresRefuel: boolean;
    rangeWarning?: string;
    reserveWarning?: string;
  };
  assumptions: { label: string; value: string; note?: string }[];
  warnings: string[];
}
