import { SimulationInput } from '../../common/simulation.types';
import {
  calculateSimulation,
  payloadMultiplier,
  simulateFuelStops,
} from './simulation.engine';
import {
  calculateEnergyForecast,
  calculateFleetComparison,
  calculateTransitionPlan,
} from './fleet.engine';

function baseInput(overrides: Partial<SimulationInput> = {}): SimulationInput {
  const input: SimulationInput = {
    vehicle: {
      name: 'Demo diesel tractor',
      powertrain: 'diesel',
      payloadCapacityT: 32,
      gvwT: 56,
      dieselConsumptionL100km: 31.5,
      hydrogenConsumptionKg100km: 0,
      dieselTankL: 600,
      hydrogenTankKg: 45,
      refuelDurationMin: 25,
      maxRangeKm: 1900,
      maintenanceCostPerKmAoa: 95,
    },
    cargo: {
      category: 'General cargo',
      weightT: 30,
      refrigeration: false,
      loadingHours: 1.5,
      unloadingHours: 1.5,
    },
    route: {
      originName: 'Port of Luanda',
      destinationName: 'Huambo warehouse',
      distanceKm: 604.8,
      returnJourney: true,
      trips: 1,
      routeSource: 'demo',
    },
    energy: {
      dieselPriceAoaPerL: 265,
      hydrogenPriceAoaPerKg: 6500,
      dieselInitialLevelPct: 100,
      hydrogenInitialLevelPct: 100,
      reservePct: 10,
      dieselTtwKgCo2PerL: 2.68,
      dieselWtwKgCo2PerL: 3.24,
      hydrogenWtwKgCo2PerKg: 2.4,
      hydrogenPathway: 'green',
      dieselReferenceL100km: 34.5,
    },
    costs: {
      driverCostPerHourAoa: 3500,
      loadingCostPerHourAoa: 4500,
      routeExpensesPerTripAoa: 15000,
      otherCostAoa: 0,
    },
    conditions: {
      roadCondition: 'good',
      traffic: 'low',
      terrain: 'flat',
      weather: 'clear',
      drivingBehaviour: 'normal',
      maintenanceCondition: 'good',
      averageSpeedKmh: 58,
      restBreakMinutes: 45,
    },
  };
  return { ...input, ...overrides };
}

describe('payloadMultiplier', () => {
  it('returns 1 at 50% payload and clamps extreme load ratios', () => {
    expect(payloadMultiplier(15, 30)).toBe(1);
    expect(payloadMultiplier(0, 30)).toBeLessThan(1);
    expect(payloadMultiplier(60, 30)).toBeLessThanOrEqual(1.25);
  });

  it('guards against a zero payload capacity', () => {
    expect(payloadMultiplier(30, 0)).toBe(1);
  });
});

describe('simulateFuelStops', () => {
  it('does not add a stop when the leg is within usable range', () => {
    const result = simulateFuelStops(400, 600, 31.5, 100, 10);
    expect(result.stops).toBe(0);
    expect(result.remaining).toBeGreaterThan(result.reserveLevel);
  });

  it('adds en-route stops for a long leg', () => {
    const result = simulateFuelStops(2400, 600, 31.5, 100, 10);
    expect(result.stops).toBeGreaterThan(0);
    expect(result.remaining).toBeGreaterThanOrEqual(result.reserveLevel);
  });

  it('assumes an origin top-up when the start level is below reserve', () => {
    const result = simulateFuelStops(100, 600, 31.5, 5, 10);
    expect(result.stops).toBe(1);
  });
});

describe('calculateSimulation', () => {
  it('computes a diesel round trip with positive consumption and costs', () => {
    const result = calculateSimulation(baseInput());
    expect(result.powertrain).toBe('diesel');
    expect(result.transport.distancePerTripKm).toBeCloseTo(1209.6, 1);
    expect(result.energy.dieselConsumedL).toBeGreaterThan(210);
    expect(result.energy.hydrogenConsumedKg).toBe(0);
    expect(result.financial.total).toBeGreaterThan(0);
    expect(result.environmental.ttwKgCo2).toBeGreaterThan(0);
    expect(result.environmental.wtwKgCo2).toBeGreaterThan(
      result.environmental.ttwKgCo2,
    );
  });

  it('treats hydrogen fuel-cell operation as zero tank-to-wheel CO₂', () => {
    const result = calculateSimulation(
      baseInput({
        vehicle: {
          ...baseInput().vehicle,
          powertrain: 'hydrogen',
          dieselConsumptionL100km: 0,
          hydrogenConsumptionKg100km: 7.5,
          hydrogenTankKg: 45,
        },
      }),
    );
    expect(result.energy.dieselConsumedL).toBe(0);
    expect(result.energy.hydrogenConsumedKg).toBeGreaterThan(0);
    expect(result.environmental.ttwKgCo2).toBe(0);
    expect(result.environmental.wtwKgCo2).toBeGreaterThan(0);
  });

  it('reports payload infeasibility and range risk clearly', () => {
    const result = calculateSimulation(
      baseInput({
        cargo: { ...baseInput().cargo, weightT: 40 },
        vehicle: {
          ...baseInput().vehicle,
          payloadCapacityT: 30,
          dieselTankL: 200,
        },
      }),
    );
    expect(result.feasibility.withinPayload).toBe(false);
    expect(result.feasibility.rangeFeasible).toBe(false);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('counts refuels required from the configured initial level', () => {
    const result = calculateSimulation(
      baseInput({
        energy: { ...baseInput().energy, dieselInitialLevelPct: 100 },
      }),
    );
    const lowStart = calculateSimulation(
      baseInput({
        energy: { ...baseInput().energy, dieselInitialLevelPct: 5 },
      }),
    );
    expect(lowStart.energy.refuelsRequiredTotal).toBeGreaterThanOrEqual(
      result.energy.refuelsRequiredTotal,
    );
    expect(lowStart.warnings.join(' ')).toContain('below the configured reserve');
  });
});

describe('fleet engines', () => {
  it('models adoption scenarios against a diesel baseline', () => {
    const comparison = calculateFleetComparison({
      fleetSize: 10,
      tripsPerWeek: 3,
      distanceKm: 604.8,
      returnJourney: true,
      cargoWeightT: 30,
      workingWeeksPerYear: 48,
      dieselConsumptionL100km: 34.5,
      hydrogenConsumptionKg100km: 7.5,
      dieselPriceAoaPerL: 265,
      hydrogenPriceAoaPerKg: 6500,
      dieselMaintenanceAoaPerKm: 95,
      hydrogenMaintenanceAoaPerKm: 70,
      dieselTtwKgPerL: 2.68,
      dieselWtwKgPerL: 3.24,
      hydrogenWtwKgPerKg: 2.4,
      stationDailyCapacityKg: 400,
      truckRangeKm: 500,
      adoptionRatesPct: [0, 50, 100],
    });
    expect(comparison.scenarios).toHaveLength(3);
    expect(comparison.scenarios[0].annual.dieselL).toBeGreaterThan(0);
    expect(comparison.scenarios[2].annual.hydrogenKg).toBeGreaterThan(0);
    expect(comparison.scenarios[2].annual.co2TtwKg).toBe(0);
    expect(comparison.scenarios[2].co2AvoidedTtwKg).toBeGreaterThan(0);
    expect(comparison.scenarios[2].annual.dieselAvoidedL).toBeGreaterThan(0);
  });

  it('produces a transition timeline with cumulative investment', () => {
    const transition = calculateTransitionPlan({
      fleetSize: 10,
      targetAdoptionPct: 50,
      annualKmPerVehicle: 120000,
      dieselConsumptionL100km: 34.5,
      hydrogenConsumptionKg100km: 7.5,
      dieselPriceAoaPerL: 265,
      hydrogenPriceAoaPerKg: 6500,
      dieselTruckCostAoa: 185_000_000,
      hydrogenTruckCostAoa: 320_000_000,
      stationCapexAoa: 550_000_000,
      stationDailyCapacityKg: 400,
      years: 5,
      rampYears: 3,
      dieselMaintenanceAoaPerKm: 95,
      hydrogenMaintenanceAoaPerKm: 70,
      dieselTtwKgPerL: 2.68,
      dieselWtwKgPerL: 3.24,
      hydrogenWtwKgPerKg: 2.4,
    });
    expect(transition.timeline).toHaveLength(5);
    expect(transition.finalAdoptionPct).toBeCloseTo(50, 1);
    expect(transition.totalInvestmentAoa).toBeGreaterThan(0);
    expect(transition.timeline[4].cumulativeInvestmentAoa).toBeGreaterThan(0);
  });

  it('forecasts hydrogen demand from fleet and trip inputs', () => {
    const forecast = calculateEnergyForecast({
      fleetSize: 10,
      tripsPerWeek: 3,
      distanceKm: 604.8,
      returnJourney: true,
      dieselConsumptionL100km: 34.5,
      hydrogenConsumptionKg100km: 7.5,
      adoptionPct: 30,
      workingWeeksPerYear: 48,
    });
    expect(forecast.hydrogenVehicles).toBe(3);
    expect(forecast.weekly.hydrogenKg).toBeGreaterThan(0);
    expect(forecast.annual.hydrogenKg).toBeGreaterThan(forecast.weekly.hydrogenKg);
  });
});
