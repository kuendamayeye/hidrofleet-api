export interface FleetComparisonInput {
  fleetSize: number;
  tripsPerWeek: number;
  distanceKm: number;
  returnJourney: boolean;
  cargoWeightT: number;
  workingWeeksPerYear: number;
  dieselConsumptionL100km: number;
  hydrogenConsumptionKg100km: number;
  dieselPriceAoaPerL: number;
  hydrogenPriceAoaPerKg: number;
  dieselMaintenanceAoaPerKm: number;
  hydrogenMaintenanceAoaPerKm: number;
  dieselTtwKgPerL: number;
  dieselWtwKgPerL: number;
  hydrogenWtwKgPerKg: number;
  stationDailyCapacityKg: number;
  truckRangeKm: number;
  adoptionRatesPct?: number[];
}

export interface FleetScenario {
  adoptionPct: number;
  dieselVehicles: number;
  hydrogenVehicles: number;
  weekly: {
    distanceKm: number;
    dieselL: number;
    hydrogenKg: number;
    energyCostAoa: number;
    maintenanceCostAoa: number;
    totalCostAoa: number;
    co2TtwKg: number;
    co2WtwKg: number;
  };
  monthly: FleetScenario['weekly'];
  annual: FleetScenario['weekly'] & {
    tonnesTransported: number;
    costPerTonneAoa: number;
    dieselAvoidedL: number;
    hydrogenDemandKg: number;
  };
  stationsForDemand: number;
  stationsForRouteCoverage: number;
  co2AvoidedTtwKg: number;
  co2AvoidedWtwKg: number;
  annualCostDeltaVsDieselAoa: number;
  h2ShareOfDistancePct: number;
}

export interface FleetComparisonResult {
  scenarios: FleetScenario[];
  baselineAnnualCostAoa: number;
  baselineAnnualCo2TtwKg: number;
  baselineAnnualCo2WtwKg: number;
  assumptions: { label: string; value: string }[];
  warnings: string[];
}

const emptyPeriod = () => ({
  distanceKm: 0,
  dieselL: 0,
  hydrogenKg: 0,
  energyCostAoa: 0,
  maintenanceCostAoa: 0,
  totalCostAoa: 0,
  co2TtwKg: 0,
  co2WtwKg: 0,
});

export function calculateFleetComparison(
  input: FleetComparisonInput,
): FleetComparisonResult {
  const rates = input.adoptionRatesPct ?? [0, 30, 50, 100];
  const weeks = Math.max(1, input.workingWeeksPerYear);
  const legs = input.returnJourney ? 2 : 1;
  const distancePerVehicleWeek =
    input.distanceKm * legs * Math.max(0, input.tripsPerWeek);
  const fleetSize = Math.max(0, input.fleetSize);

  const buildScenario = (rate: number): FleetScenario => {
    const adoptionPct = Math.max(0, Math.min(100, rate));
    const hydrogenVehicles = Math.round((fleetSize * adoptionPct) / 100);
    const dieselVehicles = fleetSize - hydrogenVehicles;
    const h2Distance = distancePerVehicleWeek * hydrogenVehicles;
    const dieselDistance = distancePerVehicleWeek * dieselVehicles;

    const weeklyHydrogenKg =
      (h2Distance * Math.max(0, input.hydrogenConsumptionKg100km)) / 100;
    const weeklyDieselL =
      (dieselDistance * Math.max(0, input.dieselConsumptionL100km)) / 100;

    const energyCost =
      weeklyDieselL * input.dieselPriceAoaPerL +
      weeklyHydrogenKg * input.hydrogenPriceAoaPerKg;
    const maintenance =
      dieselDistance * input.dieselMaintenanceAoaPerKm +
      h2Distance * input.hydrogenMaintenanceAoaPerKm;
    const co2Ttw =
      weeklyDieselL * input.dieselTtwKgPerL +
      weeklyHydrogenKg * 0; // tank-to-wheel hydrogen
    const co2Wtw =
      weeklyDieselL * input.dieselWtwKgPerL +
      weeklyHydrogenKg * input.hydrogenWtwKgPerKg;

    const weekly = {
      distanceKm: h2Distance + dieselDistance,
      dieselL: weeklyDieselL,
      hydrogenKg: weeklyHydrogenKg,
      energyCostAoa: energyCost,
      maintenanceCostAoa: maintenance,
      totalCostAoa: energyCost + maintenance,
      co2TtwKg: co2Ttw,
      co2WtwKg: co2Wtw,
    };

    const annualDistance = weekly.distanceKm * weeks;
    const annualTonnage = annualDistance * Math.max(0, input.cargoWeightT);
    const annual = {
      distanceKm: annualDistance,
      dieselL: weekly.dieselL * weeks,
      hydrogenKg: weekly.hydrogenKg * weeks,
      energyCostAoa: weekly.energyCostAoa * weeks,
      maintenanceCostAoa: weekly.maintenanceCostAoa * weeks,
      totalCostAoa: weekly.totalCostAoa * weeks,
      co2TtwKg: weekly.co2TtwKg * weeks,
      co2WtwKg: weekly.co2WtwKg * weeks,
      tonnesTransported: annualTonnage,
      costPerTonneAoa:
        annualTonnage > 0
          ? (weekly.totalCostAoa * weeks) / annualTonnage
          : 0,
      dieselAvoidedL: 0,
      hydrogenDemandKg: weekly.hydrogenKg * weeks,
    };

    const dailyH2 = annual.hydrogenDemandKg / 365;
    const stationsForDemand =
      dailyH2 > 0 && input.stationDailyCapacityKg > 0
        ? Math.ceil(dailyH2 / input.stationDailyCapacityKg)
        : 0;
    const stationsForRouteCoverage =
      hydrogenVehicles > 0 && input.truckRangeKm > 0
        ? Math.max(1, Math.ceil(input.distanceKm / input.truckRangeKm))
        : 0;

    return {
      adoptionPct,
      dieselVehicles,
      hydrogenVehicles,
      weekly,
      monthly: {
        distanceKm: weekly.distanceKm * (weeks / 12),
        dieselL: weekly.dieselL * (weeks / 12),
        hydrogenKg: weekly.hydrogenKg * (weeks / 12),
        energyCostAoa: weekly.energyCostAoa * (weeks / 12),
        maintenanceCostAoa: weekly.maintenanceCostAoa * (weeks / 12),
        totalCostAoa: weekly.totalCostAoa * (weeks / 12),
        co2TtwKg: weekly.co2TtwKg * (weeks / 12),
        co2WtwKg: weekly.co2WtwKg * (weeks / 12),
      },
      annual,
      stationsForDemand,
      stationsForRouteCoverage,
      co2AvoidedTtwKg: 0,
      co2AvoidedWtwKg: 0,
      annualCostDeltaVsDieselAoa: 0,
      h2ShareOfDistancePct:
        weekly.distanceKm > 0 ? (h2Distance / weekly.distanceKm) * 100 : 0,
    };
  };

  const scenarios = rates.map(buildScenario);
  const baseline = buildScenario(0) ?? scenarios[0];

  for (const scenario of scenarios) {
    scenario.co2AvoidedTtwKg =
      baseline.annual.co2TtwKg - scenario.annual.co2TtwKg;
    scenario.co2AvoidedWtwKg =
      baseline.annual.co2WtwKg - scenario.annual.co2WtwKg;
    scenario.annualCostDeltaVsDieselAoa =
      scenario.annual.totalCostAoa - baseline.annual.totalCostAoa;
    scenario.annual.dieselAvoidedL =
      baseline.annual.dieselL - scenario.annual.dieselL;
  }

  const assumptions = [
    {
      label: 'Working weeks',
      value: `${weeks} weeks/year`,
    },
    {
      label: 'Diesel consumption',
      value: `${input.dieselConsumptionL100km} L/100 km`,
    },
    {
      label: 'Hydrogen consumption',
      value: `${input.hydrogenConsumptionKg100km} kg/100 km`,
    },
    {
      label: 'Diesel price',
      value: `${input.dieselPriceAoaPerL.toLocaleString('en-US')} AOA/L (synthetic)`,
    },
    {
      label: 'Hydrogen price',
      value: `${input.hydrogenPriceAoaPerKg.toLocaleString('en-US')} AOA/kg (assumption)`,
    },
    {
      label: 'Diesel emissions',
      value: `${input.dieselTtwKgPerL} kg CO₂/L TTW · ${input.dieselWtwKgPerL} kg CO₂e/L WTW`,
    },
    {
      label: 'Hydrogen pathway emissions',
      value: `${input.hydrogenWtwKgPerKg} kg CO₂e/kg WTW`,
    },
  ];

  const warnings = [
    'Fleet comparison is a planning estimate. It assumes constant consumption rates for the configured cargo and route conditions.',
    'Station counts are coverage estimates based on daily demand and a single refuelling stop per truck range, not engineering designs.',
  ];

  return {
    scenarios,
    baselineAnnualCostAoa: baseline.annual.totalCostAoa,
    baselineAnnualCo2TtwKg: baseline.annual.co2TtwKg,
    baselineAnnualCo2WtwKg: baseline.annual.co2WtwKg,
    assumptions,
    warnings,
  };
}

export interface TransitionInput {
  fleetSize: number;
  targetAdoptionPct: number;
  annualKmPerVehicle: number;
  dieselConsumptionL100km: number;
  hydrogenConsumptionKg100km: number;
  dieselPriceAoaPerL: number;
  hydrogenPriceAoaPerKg: number;
  dieselTruckCostAoa: number;
  hydrogenTruckCostAoa: number;
  stationCapexAoa: number;
  stationDailyCapacityKg: number;
  years: number;
  rampYears: number;
  dieselMaintenanceAoaPerKm: number;
  hydrogenMaintenanceAoaPerKm: number;
  dieselTtwKgPerL: number;
  dieselWtwKgPerL: number;
  hydrogenWtwKgPerKg: number;
}

export interface TransitionYear {
  year: number;
  label: string;
  adoptionPct: number;
  hydrogenVehicles: number;
  dieselVehicles: number;
  newHydrogenVehicles: number;
  newStations: number;
  stations: number;
  hydrogenDemandKg: number;
  dieselAvoidedL: number;
  vehicleCapexAoa: number;
  stationCapexAoa: number;
  investmentAoa: number;
  cumulativeInvestmentAoa: number;
  annualEnergyCostDeltaAoa: number;
  annualMaintenanceDeltaAoa: number;
  annualOpexDeltaAoa: number;
  cumulativeOpexDeltaAoa: number;
  co2AvoidedTtwKg: number;
  co2AvoidedWtwKg: number;
  cumulativeCo2AvoidedTtwKg: number;
  cumulativeCo2AvoidedWtwKg: number;
}

export interface TransitionResult {
  input: TransitionInput;
  finalAdoptionPct: number;
  totalHydrogenVehicles: number;
  totalInvestmentAoa: number;
  annualHydrogenDemandKg: number;
  annualDieselAvoidedL: number;
  annualCo2AvoidedTtwKg: number;
  annualCo2AvoidedWtwKg: number;
  annualOpexDeltaAoa: number;
  paybackYears: number | null;
  timeline: TransitionYear[];
  assumptions: { label: string; value: string }[];
  warnings: string[];
}

export function calculateTransitionPlan(
  input: TransitionInput,
): TransitionResult {
  const years = Math.max(1, Math.round(input.years));
  const rampYears = Math.max(1, input.rampYears);
  const fleetSize = Math.max(0, input.fleetSize);
  const target = Math.max(0, Math.min(100, input.targetAdoptionPct));
  const annualKm = Math.max(0, input.annualKmPerVehicle);
  const timeline: TransitionYear[] = [];

  let previousH2 = 0;
  let previousStations = 0;
  let cumulativeInvestment = 0;
  let cumulativeOpexDelta = 0;
  let cumulativeCo2Ttw = 0;
  let cumulativeCo2Wtw = 0;
  let paybackYears: number | null = null;

  for (let year = 1; year <= years; year++) {
    const ramp = Math.min(1, year / rampYears);
    const adoptionPct = target * ramp;
    const hydrogenVehicles = Math.round((fleetSize * adoptionPct) / 100);
    const dieselVehicles = fleetSize - hydrogenVehicles;
    const newHydrogenVehicles = Math.max(0, hydrogenVehicles - previousH2);

    const totalDistance = fleetSize * annualKm;
    const h2Distance = hydrogenVehicles * annualKm;
    const dieselDistance = dieselVehicles * annualKm;
    const hydrogenDemandKg =
      (h2Distance * input.hydrogenConsumptionKg100km) / 100;
    const dieselConsumedL =
      (dieselDistance * input.dieselConsumptionL100km) / 100;
    const dieselAvoidedL =
      (totalDistance * input.dieselConsumptionL100km) / 100 -
      (hydrogenVehicles * annualKm * input.dieselConsumptionL100km) / 100;

    const dailyH2 = hydrogenDemandKg / 365;
    const stations =
      input.stationDailyCapacityKg > 0
        ? Math.ceil(dailyH2 / input.stationDailyCapacityKg)
        : 0;
    const newStations = Math.max(0, stations - previousStations);

    const vehicleCapex =
      newHydrogenVehicles *
      Math.max(0, input.hydrogenTruckCostAoa - input.dieselTruckCostAoa);
    const stationCapex = newStations * input.stationCapexAoa;
    const investment = vehicleCapex + stationCapex;

    const energyCostDelta =
      hydrogenDemandKg * input.hydrogenPriceAoaPerKg -
      dieselAvoidedL * input.dieselPriceAoaPerL;
    const maintenanceDelta =
      h2Distance * input.hydrogenMaintenanceAoaPerKm -
      hydrogenVehicles * annualKm * input.dieselMaintenanceAoaPerKm;
    const opexDelta = energyCostDelta + maintenanceDelta;

    const co2AvoidedTtw =
      dieselAvoidedL * input.dieselTtwKgPerL;
    const co2AvoidedWtw =
      dieselAvoidedL * input.dieselWtwKgPerL -
      hydrogenDemandKg * input.hydrogenWtwKgPerKg;

    cumulativeInvestment += investment;
    cumulativeOpexDelta += opexDelta;
    cumulativeCo2Ttw += co2AvoidedTtw;
    cumulativeCo2Wtw += co2AvoidedWtw;

    if (
      paybackYears === null &&
      cumulativeOpexDelta < 0 &&
      cumulativeInvestment > 0 &&
      -cumulativeOpexDelta >= cumulativeInvestment
    ) {
      paybackYears = year;
    }

    timeline.push({
      year,
      label: `Year ${year}`,
      adoptionPct,
      hydrogenVehicles,
      dieselVehicles,
      newHydrogenVehicles,
      newStations,
      stations,
      hydrogenDemandKg,
      dieselAvoidedL,
      vehicleCapexAoa: vehicleCapex,
      stationCapexAoa: stationCapex,
      investmentAoa: investment,
      cumulativeInvestmentAoa: cumulativeInvestment,
      annualEnergyCostDeltaAoa: energyCostDelta,
      annualMaintenanceDeltaAoa: maintenanceDelta,
      annualOpexDeltaAoa: opexDelta,
      cumulativeOpexDeltaAoa: cumulativeOpexDelta,
      co2AvoidedTtwKg: co2AvoidedTtw,
      co2AvoidedWtwKg: co2AvoidedWtw,
      cumulativeCo2AvoidedTtwKg: cumulativeCo2Ttw,
      cumulativeCo2AvoidedWtwKg: cumulativeCo2Wtw,
    });

    previousH2 = hydrogenVehicles;
    previousStations = stations;
  }

  const final = timeline[timeline.length - 1];
  return {
    input,
    finalAdoptionPct: final.adoptionPct,
    totalHydrogenVehicles: final.hydrogenVehicles,
    totalInvestmentAoa: cumulativeInvestment,
    annualHydrogenDemandKg: final.hydrogenDemandKg,
    annualDieselAvoidedL: final.dieselAvoidedL,
    annualCo2AvoidedTtwKg: final.co2AvoidedTtwKg,
    annualCo2AvoidedWtwKg: final.co2AvoidedWtwKg,
    annualOpexDeltaAoa: final.annualOpexDeltaAoa,
    paybackYears,
    timeline,
    assumptions: [
      {
        label: 'Transition ramp',
        value: `${target}% hydrogen adoption reached over ${rampYears} year(s)`,
      },
      {
        label: 'Vehicle costs',
        value: `Diesel ${input.dieselTruckCostAoa.toLocaleString('en-US')} AOA · hydrogen ${input.hydrogenTruckCostAoa.toLocaleString('en-US')} AOA (assumptions)`,
      },
      {
        label: 'Station cost',
        value: `${input.stationCapexAoa.toLocaleString('en-US')} AOA per station (planning assumption)`,
      },
      {
        label: 'Annual distance',
        value: `${annualKm.toLocaleString('en-US')} km per vehicle`,
      },
      {
        label: 'Hydrogen price',
        value: `${input.hydrogenPriceAoaPerKg.toLocaleString('en-US')} AOA/kg (assumption)`,
      },
    ],
    warnings: [
      'Transition economics are indicative. Vehicle and station capital costs are planning assumptions, not supplier quotations.',
      'Hydrogen is not zero-lifecycle-emission; WTW emissions depend on the production pathway.',
      'A negative net present position means the green premium exceeds operating savings in this configuration.',
    ],
  };
}

export interface EnergyForecastInput {
  fleetSize: number;
  tripsPerWeek: number;
  distanceKm: number;
  returnJourney: boolean;
  dieselConsumptionL100km: number;
  hydrogenConsumptionKg100km: number;
  adoptionPct: number;
  workingWeeksPerYear: number;
}

export interface EnergyForecastResult {
  daily: { dieselL: number; hydrogenKg: number; energyKwh: number };
  weekly: { dieselL: number; hydrogenKg: number; energyKwh: number };
  monthly: { dieselL: number; hydrogenKg: number; energyKwh: number };
  annual: { dieselL: number; hydrogenKg: number; energyKwh: number };
  hydrogenVehicles: number;
  dieselVehicles: number;
  implementationNote: string;
}

export function calculateEnergyForecast(
  input: EnergyForecastInput,
): EnergyForecastResult {
  const legs = input.returnJourney ? 2 : 1;
  const hydroVehicles = Math.round(
    (input.fleetSize * Math.max(0, Math.min(100, input.adoptionPct))) / 100,
  );
  const dieselVehicles = Math.max(0, input.fleetSize - hydroVehicles);
  const weeklyDistance =
    input.distanceKm *
    legs *
    Math.max(0, input.tripsPerWeek);

  const weeklyDiesel =
    (weeklyDistance * dieselVehicles * input.dieselConsumptionL100km) / 100;
  const weeklyHydrogen =
    (weeklyDistance * hydroVehicles * input.hydrogenConsumptionKg100km) / 100;
  const weeks = Math.max(1, input.workingWeeksPerYear);
  const annualDiesel = weeklyDiesel * weeks;
  const annualHydrogen = weeklyHydrogen * weeks;

  const period = (dieselL: number, hydrogenKg: number) => ({
    dieselL,
    hydrogenKg,
    energyKwh: dieselL * 9.96 + hydrogenKg * 33.33,
  });

  return {
    daily: period(annualDiesel / 365, annualHydrogen / 365),
    weekly: period(weeklyDiesel, weeklyHydrogen),
    monthly: period(annualDiesel / 12, annualHydrogen / 12),
    annual: period(annualDiesel, annualHydrogen),
    hydrogenVehicles: hydroVehicles,
    dieselVehicles,
    implementationNote:
      'Rule-based projection from fleet size, trip frequency and configured consumption. Not a machine-learning forecast.',
  };
}
