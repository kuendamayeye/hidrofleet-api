import * as bcrypt from 'bcryptjs';
import {
  AuditLog,
  Database,
  Driver,
  EmissionFactor,
  EnergyPrice,
  EnergyStation,
  Location,
  MaintenanceRecord,
  Notification,
  RefuelEvent,
  Report,
  Route,
  SavedScenario,
  SimulationRecord,
  Trip,
  User,
  Vehicle,
} from '../common/types';
import {
  SimulationInput,
  SimulationResult,
} from '../common/simulation.types';
import { addHours, daysAgo, daysFromNow, round } from '../common/utils';
import { calculateSimulation } from '../modules/simulations/simulation.engine';
import {
  calculateFleetComparison,
  calculateTransitionPlan,
  FleetComparisonInput,
  TransitionInput,
} from '../modules/simulations/fleet.engine';
import {
  LUANDA_HUAMBO_DISTANCE_KM,
  LUANDA_HUAMBO_DRIVE_HOURS,
  LUANDA_HUAMBO_GEOMETRY,
} from './demo-route';

export const DEMO_ORG_ID = 'org_kwanza';
export const DEMO_PASSWORD = 'Hydrofleet2026!';
export const SCHEMA_VERSION = 4;

const now = (): string => new Date().toISOString();
const passwordHash = (): string => bcrypt.hashSync(DEMO_PASSWORD, 10);

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20261207);
const pick = <T>(items: T[]): T => items[Math.floor(rand() * items.length)];

function buildUsers(): User[] {
  const hash = passwordHash();
  const base = {
    passwordHash: hash,
    organizationId: DEMO_ORG_ID,
    active: true,
    createdAt: daysAgo(240),
  };
  return [
    {
      ...base,
      id: 'usr_demo',
      email: 'demo@hydrofleet.ao',
      fullName: 'Demo Administrator',
      role: 'administrator',
      jobTitle: 'Platform Administrator',
      phone: '+244 923 100 100',
      lastLoginAt: daysAgo(0, 7),
    },
    {
      ...base,
      id: 'usr_fleet',
      email: 'ana.manuel@kwanza.ao',
      fullName: 'Ana Manuel',
      role: 'fleet_manager',
      jobTitle: 'Fleet Manager',
      phone: '+244 923 100 101',
      lastLoginAt: daysAgo(1, 9),
    },
    {
      ...base,
      id: 'usr_ops',
      email: 'paulo.domingos@kwanza.ao',
      fullName: 'Paulo Domingos',
      role: 'operations_manager',
      jobTitle: 'Operations Manager',
      phone: '+244 923 100 102',
      lastLoginAt: daysAgo(0, 8),
    },
    {
      ...base,
      id: 'usr_energy',
      email: 'joana.baptista@kwanza.ao',
      fullName: 'Joana Baptista',
      role: 'energy_analyst',
      jobTitle: 'Energy Transition Analyst',
      phone: '+244 923 100 103',
      lastLoginAt: daysAgo(2, 14),
    },
    {
      ...base,
      id: 'usr_viewer',
      email: 'viewer@kwanza.ao',
      fullName: 'Miguel Santos',
      role: 'viewer',
      jobTitle: 'Executive Director',
      phone: '+244 923 100 104',
      lastLoginAt: daysAgo(4, 11),
    },
  ];
}

function buildLocations(): Location[] {
  const createdAt = daysAgo(180);
  const rows: Omit<Location, 'id' | 'createdAt' | 'organizationId' | 'isReference'>[] = [
    { name: 'Port of Luanda', province: 'Luanda', type: 'port', lat: -8.7859, lng: 13.2319, description: 'Primary import and container gateway on the Luanda waterfront.' },
    { name: 'Viana', province: 'Luanda', type: 'city', lat: -8.904, lng: 13.371, description: 'Industrial and logistics suburb east of Luanda.' },
    { name: 'Zona Económica Especial Luanda-Bengo', province: 'Luanda', type: 'industrial', lat: -8.983, lng: 13.417, description: 'Special economic zone and manufacturing cluster.' },
    { name: 'Cacuaco', province: 'Luanda', type: 'city', lat: -8.777, lng: 13.367, description: 'Northern coastal municipality and fuel retail node.' },
    { name: 'Dondo', province: 'Cuanza Norte', type: 'city', lat: -9.6833, lng: 14.4333, description: 'Cuanza Norte transport junction and industrial town.' },
    { name: 'Quibala', province: 'Cuanza Sul', type: 'city', lat: -10.7333, lng: 14.9833, description: 'Central plateau service town on the Luanda–Huambo corridor.' },
    { name: 'Waku-Kungo', province: 'Cuanza Sul', type: 'city', lat: -11.35, lng: 15.12, description: 'Agricultural trading centre in Cuanza Sul.' },
    { name: 'Alto Hama', province: 'Huambo', type: 'city', lat: -12.2167, lng: 15.5333, description: 'Highland municipality on the approach to Huambo.' },
    { name: 'Caála', province: 'Huambo', type: 'city', lat: -12.85, lng: 15.55, description: 'Rail and agricultural hub west of Huambo city.' },
    { name: 'Huambo', province: 'Huambo', type: 'city', lat: -12.7761, lng: 15.7392, description: 'Central highlands commercial capital.' },
    { name: 'Kwanza Logistics HQ Depot', province: 'Luanda', type: 'depot', lat: -8.921, lng: 13.249, description: 'Company headquarters, workshop and primary depot.' },
    { name: 'Huambo Distribution Warehouse (demo)', province: 'Huambo', type: 'warehouse', lat: -12.79, lng: 15.762, description: 'Synthetic distribution warehouse used for the demonstration corridor.' },
    { name: 'Dondo Regional Depot', province: 'Cuanza Norte', type: 'depot', lat: -9.691, lng: 14.442, description: 'Regional staging yard for central-north operations.' },
    { name: 'Quibala Operations Yard', province: 'Cuanza Sul', type: 'depot', lat: -10.739, lng: 14.989, description: 'Overnight rest and staging point on the plateau corridor.' },
  ];
  return rows.map((row, index) => ({
    ...row,
    id: `loc_${String(index + 1).padStart(2, '0')}`,
    organizationId: null,
    isReference: true,
    createdAt,
  }));
}

const loc = (index: number) => `loc_${String(index + 1).padStart(2, '0')}`;

function buildRoutes(locations: Location[]): Route[] {
  const byName = (name: string) => locations.find((l) => l.name === name)!;
  const geometryOf = (a: Location, b: Location): [number, number][] => {
    // Simple curved approximation, used only for short secondary corridors.
    const points: [number, number][] = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const bend = Math.sin(t * Math.PI) * 0.015;
      points.push([
        +(a.lat + (b.lat - a.lat) * t + bend).toFixed(5),
        +(a.lng + (b.lng - a.lng) * t - bend * 0.5).toFixed(5),
      ]);
    }
    return points;
  };
  const createdAt = daysAgo(175);
  const mainWaypoints = [
    byName('Dondo').id,
    byName('Quibala').id,
    byName('Waku-Kungo').id,
    byName('Alto Hama').id,
  ];
  const routes: Route[] = [
    {
      id: 'rte_luanda_huambo',
      organizationId: DEMO_ORG_ID,
      name: 'Luanda Port → Huambo Distribution',
      originId: byName('Port of Luanda').id,
      destinationId: byName('Huambo Distribution Warehouse (demo)').id,
      waypointIds: mainWaypoints,
      distanceKm: LUANDA_HUAMBO_DISTANCE_KM,
      durationHours: LUANDA_HUAMBO_DRIVE_HOURS,
      source: 'demo',
      geometry: LUANDA_HUAMBO_GEOMETRY,
      notes:
        'Primary demonstration corridor (WFEO workbook baseline). 595.3 km one-way (Kuenda reported route distance); OSRM road geometry is ~604.8 km. Car travel time is not a truck operating average. Diesel reference 210–240 L loaded trip; hydrogen 8 kg/100 km planning estimate (Hyundai XCIENT).',
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'rte_huambo_luanda',
      organizationId: DEMO_ORG_ID,
      name: 'Huambo → Luanda Port (backhaul)',
      originId: byName('Huambo Distribution Warehouse (demo)').id,
      destinationId: byName('Port of Luanda').id,
      waypointIds: [...mainWaypoints].reverse(),
      distanceKm: LUANDA_HUAMBO_DISTANCE_KM,
      durationHours: LUANDA_HUAMBO_DRIVE_HOURS,
      source: 'demo',
      geometry: [...LUANDA_HUAMBO_GEOMETRY].reverse(),
      notes: 'Return leg used for agricultural backhaul demonstrations.',
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'rte_luanda_dondo',
      organizationId: DEMO_ORG_ID,
      name: 'Luanda Port → Dondo',
      originId: byName('Port of Luanda').id,
      destinationId: byName('Dondo').id,
      waypointIds: [],
      distanceKm: 180,
      durationHours: 2.9,
      source: 'estimated',
      geometry: geometryOf(byName('Port of Luanda'), byName('Dondo')),
      createdAt,
    },
    {
      id: 'rte_luanda_quibala',
      organizationId: DEMO_ORG_ID,
      name: 'Luanda Port → Quibala',
      originId: byName('Port of Luanda').id,
      destinationId: byName('Quibala').id,
      waypointIds: [],
      distanceKm: 327,
      durationHours: 5.4,
      source: 'estimated',
      geometry: geometryOf(byName('Port of Luanda'), byName('Quibala')),
      createdAt,
    },
    {
      id: 'rte_luanda_waku',
      organizationId: DEMO_ORG_ID,
      name: 'Luanda Port → Waku-Kungo',
      originId: byName('Port of Luanda').id,
      destinationId: byName('Waku-Kungo').id,
      waypointIds: [],
      distanceKm: 402,
      durationHours: 6.7,
      source: 'estimated',
      geometry: geometryOf(byName('Port of Luanda'), byName('Waku-Kungo')),
      createdAt,
    },
    {
      id: 'rte_huambo_waku',
      organizationId: DEMO_ORG_ID,
      name: 'Huambo → Waku-Kungo',
      originId: byName('Huambo Distribution Warehouse (demo)').id,
      destinationId: byName('Waku-Kungo').id,
      waypointIds: [],
      distanceKm: 187,
      durationHours: 3.2,
      source: 'estimated',
      geometry: geometryOf(byName('Huambo Distribution Warehouse (demo)'), byName('Waku-Kungo')),
      createdAt,
    },
    {
      id: 'rte_huambo_caala',
      organizationId: DEMO_ORG_ID,
      name: 'Huambo → Caála',
      originId: byName('Huambo Distribution Warehouse (demo)').id,
      destinationId: byName('Caála').id,
      waypointIds: [],
      distanceKm: 26,
      durationHours: 0.5,
      source: 'estimated',
      geometry: geometryOf(byName('Huambo Distribution Warehouse (demo)'), byName('Caála')),
      createdAt,
    },
    {
      id: 'rte_luanda_viana',
      organizationId: DEMO_ORG_ID,
      name: 'Luanda Port → Viana',
      originId: byName('Port of Luanda').id,
      destinationId: byName('Viana').id,
      waypointIds: [],
      distanceKm: 18,
      durationHours: 0.4,
      source: 'estimated',
      geometry: geometryOf(byName('Port of Luanda'), byName('Viana')),
      createdAt,
    },
  ];
  return routes;
}

function buildVehicles(): Vehicle[] {
  const createdAt = daysAgo(150);
  const v = (
    id: string,
    code: string,
    plate: string,
    manufacturer: string,
    model: string,
    year: number,
    category: string,
    energySource: Vehicle['energySource'],
    maxPayloadT: number,
    gcwT: number,
    mileageKm: number,
    tankCapacity: number,
    tankUnit: 'L' | 'kg',
    avgConsumption: number,
    status: Vehicle['status'],
    locationId: string,
    acquisitionCostAoa: number,
    acquiredAt: string,
    assignedDriverId?: string,
    notes?: string,
  ): Vehicle => ({
    id,
    organizationId: DEMO_ORG_ID,
    code,
    plate,
    manufacturer,
    model,
    year,
    category,
    energySource,
    maxPayloadT,
    gcwT,
    mileageKm,
    tankCapacity,
    tankUnit,
    avgConsumption,
    status,
    assignedDriverId,
    locationId,
    acquisitionCostAoa,
    acquiredAt,
    insuranceExpiry: daysFromNow(status === 'maintenance' ? 5 : 120 + Math.floor(rand() * 120)),
    notes,
    createdAt,
    updatedAt: createdAt,
    archivedAt: status === 'archived' ? daysAgo(14) : undefined,
  });

  return [
    v('veh_001', 'VH-001', 'LD-09-24-MN', 'Hyundai', 'XCIENT Fuel Cell', 2024, 'Heavy-duty articulated', 'hydrogen', 24, 42, 68400, 31.08, 'kg', 8.0, 'active', loc(11), 292_000_000, daysAgo(420), 'drv_01', 'Hyundai XCIENT Fuel Cell reference vehicle (WFEO hackathon). 7x350-bar tanks, 31.08 kg nominal storage. Planning consumption 8 kg/100 km (not measured on this route). Cargo capacity ~18–24 t; GVW up to 42 t.'),
    v('veh_002', 'VH-002', 'LD-10-11-H2', 'Hyundai', 'XCIENT Fuel Cell', 2025, 'Heavy-duty articulated', 'hydrogen', 24, 42, 31200, 31.08, 'kg', 8.0, 'in_transit', loc(0), 295_000_000, daysAgo(180), 'drv_02', 'Second Hyundai XCIENT Fuel Cell (hydrogen). Same nominal tank 31.08 kg @350 bar; used for corridor hydrogen simulations.'),
    v('veh_003', 'VD-001', 'LD-07-55-DL', 'Hyundai', 'XCIENT Diesel', 2023, 'Heavy-duty articulated', 'diesel', 24, 42, 128500, 600, 'L', 35.3, 'active', loc(8), 185_000_000, daysAgo(760), 'drv_03', 'Hyundai XCIENT diesel baseline truck for diesel-vs-hydrogen comparison. Workbook baseline 35.3 L/100km (210 L / 595.3 km loaded).'),
  ];
}

function buildDrivers(vehicles: Vehicle[]): Driver[] {
  const rows = [
    ['drv_01', 'DRV-001', 'José Kiala', 'DL-ANG-2019-0451', 'CE', 128, 168000, 'available', 4.8, 720],
    ['drv_02', 'DRV-002', 'Maria Domingos', 'DL-ANG-2020-1128', 'CE', 96, 124500, 'on_trip', 4.7, 540],
    ['drv_03', 'DRV-003', 'Paulo Ngunza', 'DL-ANG-2018-0833', 'CE', 164, 214300, 'available', 4.6, 980],
  ] as const;
  return rows.map((row, i) => ({
    id: row[0],
    organizationId: DEMO_ORG_ID,
    employeeId: row[1],
    fullName: row[2],
    licenseNumber: row[3],
    licenseCategory: row[4],
    licenseExpiry: i === 1 ? daysFromNow(45) : daysFromNow(300 + i * 90),
    phone: `+244 92${i + 1} 45${i} ${String(120 + i * 7).padStart(3, '0')}`,
    email: `${row[2].toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/\s+/g, '.')}@kwanza.ao`,
    vehicleId: vehicles.find((v) => v.assignedDriverId === row[0])?.id,
    availability: row[7] as Driver['availability'],
    rating: row[8],
    totalTrips: row[5],
    totalKm: row[6],
    joinedAt: daysAgo(row[9]),
    notes: i === 1 ? 'License due for renewal soon — schedule appointment.' : undefined,
  }));
}

function buildStations(): EnergyStation[] {
  const createdAt = daysAgo(120);
  const s = (
    id: string,
    name: string,
    energyType: EnergyStation['energyType'],
    status: EnergyStation['status'],
    lat: number,
    lng: number,
    province: string,
    storageCapacity: number,
    capacityUnit: 'L' | 'kg',
    dailyCapacity: number,
    priceAoaPerUnit: number,
    operatingHours: string,
    hydrogenPathway?: EnergyStation['hydrogenPathway'],
    notes?: string,
  ): EnergyStation => ({
    id,
    organizationId: DEMO_ORG_ID,
    name,
    energyType,
    status,
    lat,
    lng,
    province,
    storageCapacity,
    capacityUnit,
    dailyCapacity,
    priceAoaPerUnit,
    operatingHours,
    hydrogenPathway,
    notes,
    createdAt,
  });

  return [
    // Diesel stations: brand/location anchored to real stations observed on OSM/Google Maps where possible.
    // Storage/capacity/price/hours are demo planning assumptions (not verified on the ground).
    s('sta_01', 'Sonangol (Luanda port area)', 'diesel', 'existing', -8.7865, 13.2325, 'Luanda', 120000, 'L', 30000, 265, '24 hours', undefined, 'Real brand/location anchor (Luanda port area). Capacity/price/hours are demo assumptions; verify on ground.'),
    s('sta_04', 'Sonangol Dondo', 'diesel', 'existing', -9.6815511, 14.4191481, 'Cuanza Norte', 45000, 'L', 12000, 270, '06:00–20:00', undefined, 'Location anchored to OSM (Sonangol, EN321, Dondo). Capacity/price/hours are demo assumptions; verify on ground.'),
    s('sta_05', 'Pumangol Quibala', 'diesel', 'existing', -10.7523559, 14.9926886, 'Cuanza Sul', 30000, 'L', 8000, 274, '06:00–20:00', undefined, 'Location anchored to OSM (Pumangol, Quibala). Capacity/price/hours are demo assumptions; verify on ground.'),
    s('sta_06', 'Sonangol Waku-Kungo', 'diesel', 'existing', -11.351, 15.121, 'Cuanza Sul', 35000, 'L', 9000, 276, '06:00–20:00', undefined, 'Brand/location anchor (Waku-Kungo). Capacity/price/hours are demo assumptions; verify on ground.'),
    s('sta_07', 'Pumangol Alto Hama', 'diesel', 'existing', -12.217, 15.534, 'Huambo', 20000, 'L', 6000, 279, '07:00–19:00', undefined, 'Brand/location anchor (Alto Hama). Capacity/price/hours are demo assumptions; verify on ground.'),
    s('sta_09', 'Sonangol Huambo (Canata/EN 260)', 'diesel', 'existing', -12.7602601, 15.7657910, 'Huambo', 60000, 'L', 16000, 270, '24 hours', undefined, 'Location anchored to OSM (Sonangol, EN 260, Canata, Huambo). Capacity/price/hours are demo assumptions; verify on ground.'),
    s('sta_10', 'Luanda Green Hydrogen Hub', 'hydrogen', 'proposed', -8.8, 13.24, 'Luanda', 1200, 'kg', 600, 6200, 'Planned 24 hours', 'green', 'Pre-feasibility proposal only. Not an operational facility. Storage 1,200 kg / supply 600 kg/day (planning).'),
    s('sta_12', 'Quibala Hydrogen Corridor Stop', 'hydrogen', 'simulated', -10.73, 14.99, 'Cuanza Sul', 400, 'kg', 200, 6800, 'Simulated', 'green', 'Simulation-only refuelling assumption. Provisional split: 332 km Luanda–Quibala + 269 km Quibala–Huambo (601 km total). Full tank (31.08 kg) gives 4.52 kg at Quibala; minimum top-up 17.00 kg (R_dest=0) or 20.00 kg (R_dest=3 kg). Not operational.'),
    s('sta_15', 'Huambo Hydrogen Depot (agricultural logistics hub)', 'hydrogen', 'proposed', -12.79, 15.76, 'Huambo', 900, 'kg', 450, 6400, 'Planned 06:00–21:00', 'green', 'Proposed destination-end depot serving agricultural/central-highlands logistics. Not operational. Storage 900 kg / supply 450 kg/day (planning).'),
  ];
}

function buildEnergyPrices(): EnergyPrice[] {
  return [
    {
      id: 'prc_diesel',
      organizationId: DEMO_ORG_ID,
      energyType: 'diesel',
      priceAoaPerUnit: 265,
      unit: 'L',
      effectiveDate: daysAgo(30),
      source: 'Synthetic average of Angolan retail diesel prices used for the demo',
      isAssumption: true,
    },
    {
      id: 'prc_h2_green',
      organizationId: DEMO_ORG_ID,
      energyType: 'hydrogen',
      priceAoaPerUnit: 6500,
      unit: 'kg',
      effectiveDate: daysAgo(30),
      source: 'Planning assumption for delivered green hydrogen (not a quoted Angolan price)',
      isAssumption: true,
    },
  ];
}

function buildEmissionFactors(): EmissionFactor[] {
  return [
    { id: 'ef_d_ttw', fuelType: 'diesel_ttw', label: 'Diesel tank-to-wheel', factorKgCo2ePerUnit: 2.68, unit: 'L', source: 'IPCC default combustion factor', isAssumption: false },
    { id: 'ef_d_wtw', fuelType: 'diesel_wtw', label: 'Diesel well-to-wheel', factorKgCo2ePerUnit: 3.24, unit: 'L', source: 'JEC well-to-wheel estimate', isAssumption: true },
    { id: 'ef_h_ttw', fuelType: 'hydrogen_ttw', label: 'Hydrogen fuel-cell tank-to-wheel', factorKgCo2ePerUnit: 0, unit: 'kg', source: 'No tailpipe CO₂ from hydrogen fuel cells', isAssumption: false },
    { id: 'ef_h_green', fuelType: 'hydrogen_green_wtw', label: 'Green hydrogen well-to-wheel', factorKgCo2ePerUnit: 2.4, unit: 'kg', source: 'Planning assumption including production and compression', isAssumption: true },
    { id: 'ef_h_blue', fuelType: 'hydrogen_blue_wtw', label: 'Blue hydrogen well-to-wheel', factorKgCo2ePerUnit: 5.5, unit: 'kg', source: 'Planning assumption including carbon capture', isAssumption: true },
    { id: 'ef_h_grey', fuelType: 'hydrogen_grey_wtw', label: 'Grey hydrogen well-to-wheel', factorKgCo2ePerUnit: 12, unit: 'kg', source: 'Steam methane reforming estimate', isAssumption: true },
  ];
}

function tripMetrics(
  vehicle: Vehicle,
  distanceKm: number,
  returnJourney: boolean,
  cargoWeightT: number,
  cargoCategory: string,
  opts: { revenueRate?: number; emptyReturn?: boolean } = {},
) {
  const legs = returnJourney ? 2 : 1;
  const totalDistance = distanceKm * legs;
  const loadRatio = Math.min(1.2, cargoWeightT / Math.max(vehicle.maxPayloadT, 1));
  const loadFactor = Math.min(1.25, Math.max(0.8, 1 + 0.25 * (loadRatio - 0.5)));
  const conditionFactor = 1.02 + rand() * 0.12;
  const isHydrogen = vehicle.energySource === 'hydrogen';
  const baseDiesel = vehicle.energySource === 'hybrid' ? vehicle.avgConsumption : isHydrogen ? 0 : vehicle.avgConsumption;
  const dieselPer100 = baseDiesel * loadFactor * conditionFactor;
  const hydrogenPer100 = isHydrogen ? vehicle.avgConsumption * loadFactor * conditionFactor : 0;
  const dieselL = (totalDistance * dieselPer100) / 100;
  const hydrogenKg = (totalDistance * hydrogenPer100) / 100;
  const energyCost = dieselL * 265 + hydrogenKg * 6500;
  const drivingHours = totalDistance / 58;
  const supportingHours = 3.2 + (returnJourney ? 2.1 : 0);
  const operatingCost =
    energyCost +
    (drivingHours + supportingHours) * 3500 +
    totalDistance * (isHydrogen ? 70 : 95) +
    15000 * legs;
  const rate = opts.revenueRate ?? (cargoCategory === 'Agricultural produce' ? 72 : 88);
  const revenue = cargoWeightT * distanceKm * rate * (opts.emptyReturn ? 0.15 : 1);
  const co2Ttw = dieselL * 2.68;
  const co2Wtw = dieselL * 3.24 + hydrogenKg * 2.4;
  return {
    dieselL: round(dieselL, 1),
    hydrogenKg: round(hydrogenKg, 1),
    energyCostAoa: round(energyCost, 0),
    operatingCostAoa: round(operatingCost, 0),
    revenueAoa: round(revenue, 0),
    co2TtwKg: round(co2Ttw, 1),
    co2WtwKg: round(co2Wtw, 1),
  };
}

function buildTrips(vehicles: Vehicle[], drivers: Driver[], routes: Route[]): Trip[] {
  const h2a = vehicles.find((v) => v.id === 'veh_001') ?? vehicles[0];
  const h2b = vehicles.find((v) => v.id === 'veh_002') ?? vehicles[0];
  const diesel = vehicles.find((v) => v.id === 'veh_003') ?? vehicles[0];
  const d1 = drivers.find((d) => d.id === 'drv_01') ?? drivers[0];
  const d2 = drivers.find((d) => d.id === 'drv_02') ?? drivers[0];
  const d3 = drivers.find((d) => d.id === 'drv_03') ?? drivers[0];
  const trips: Trip[] = [];
  let counter = 1;

  const createTrip = (
    routeId: string,
    status: Trip['status'],
    vehicle: Vehicle,
    driver: Driver,
    opts: {
      hoursAgo?: number;
      daysAgo?: number;
      returnJourney?: boolean;
      cargo?: string;
      cargoWeight?: number;
      emptyReturn?: boolean;
      notes?: string;
      onTime?: boolean;
    } = {},
  ): Trip => {
    const route = routes.find((r) => r.id === routeId) ?? routes[0];
    const cargoCategory = opts.cargo ?? 'General cargo';
    const cargoWeightT = opts.cargoWeight ?? 24;
    const returnJourney = opts.returnJourney ?? false;
    const base = new Date();
    if (opts.daysAgo !== undefined) {
      base.setTime(base.getTime() - opts.daysAgo * 24 * 3600_000);
      base.setUTCHours(7 + (counter % 5), 15 * (counter % 3), 0, 0);
    } else if (opts.hoursAgo !== undefined) {
      base.setTime(base.getTime() - opts.hoursAgo * 3600_000);
    } else {
      base.setUTCHours(8, 0, 0, 0);
    }
    const plannedDeparture = base.toISOString();
    const drivingHours = (route.distanceKm * (returnJourney ? 2 : 1)) / 58;
    const plannedArrival = addHours(plannedDeparture, Math.max(3, drivingHours + 3.5 + (returnJourney ? 2 : 0)));
    const metrics = tripMetrics(vehicle, route.distanceKm, returnJourney, cargoWeightT, cargoCategory, {
      emptyReturn: opts.emptyReturn,
      revenueRate: routeId === 'rte_huambo_luanda' ? 72 : 88,
    });
    const completed = status === 'completed';
    const inTransit = ['in_transit', 'delayed'].includes(status);
    const onTime = opts.onTime ?? (status !== 'delayed');
    const actualDeparture = completed || inTransit ? addHours(plannedDeparture, 0.4) : undefined;
    const actualArrival = completed ? addHours(plannedArrival, onTime ? 0.6 : 3.2) : undefined;
    const id = `trp_${String(counter++).padStart(3, '0')}`;
    return {
      id,
      organizationId: DEMO_ORG_ID,
      ref: `TRP-2026-${String(1000 + counter).slice(-4)}`,
      originId: route.originId,
      destinationId: route.destinationId,
      routeId: route.id,
      vehicleId: vehicle.id,
      driverId: driver.id,
      cargoCategory,
      cargoWeightT,
      plannedDeparture,
      plannedArrival,
      actualDeparture,
      actualArrival,
      status,
      distanceKm: route.distanceKm,
      returnJourney,
      ...metrics,
      onTime,
      emptyReturn: opts.emptyReturn ?? false,
      notes: opts.notes,
      createdBy: 'usr_ops',
      createdAt: addHours(plannedDeparture, -20),
      updatedAt: daysAgo(0, 6),
    };
  };

  // Demo trips (spread over last 90 days) covering diesel + hydrogen XCIENT trucks.
  trips.push(
    // Current / recent
    createTrip('rte_luanda_huambo', 'in_transit', h2b, d2, { hoursAgo: 9, cargo: 'Shipping containers', cargoWeight: 24, notes: 'In-transit Luanda Port to Huambo (Hydrogen XCIENT VH-002).' }),
    createTrip('rte_luanda_huambo', 'delayed', diesel, d3, { hoursAgo: 26, cargo: 'Industrial equipment', cargoWeight: 24, onTime: false, notes: 'Delayed near Quibala (planned refuelling checkpoint).' }),
    createTrip('rte_huambo_luanda', 'scheduled', h2a, d1, { returnJourney: false, cargo: 'Agricultural produce', cargoWeight: 20, notes: 'Planned backhaul (Huambo → Luanda) on hydrogen truck.' }),
    createTrip('rte_luanda_huambo', 'scheduled', diesel, d3, { returnJourney: true, cargo: 'General merchandise', cargoWeight: 24, notes: 'Scheduled round trip (diesel baseline comparison).' }),
    createTrip('rte_luanda_lobito', 'scheduled', diesel, d3, { cargo: 'Fuel products', cargoWeight: 22, notes: 'Scheduled Luanda–Lobito corridor run (diesel).' }),

    // Completed (recent)
    createTrip('rte_luanda_huambo', 'completed', h2a, d1, { daysAgo: 3, cargo: 'Construction materials', cargoWeight: 24, notes: 'Baseline Luanda–Huambo delivery (doc reference corridor, 595.3 km).' }),
    createTrip('rte_luanda_huambo', 'completed', diesel, d3, { daysAgo: 6, cargo: 'Construction materials', cargoWeight: 24, notes: 'Diesel baseline delivery (same corridor, comparison data).' }),
    createTrip('rte_huambo_luanda', 'completed', h2a, d1, { daysAgo: 10, cargo: 'Agricultural produce', cargoWeight: 20, notes: 'Hydrogen backhaul completed.' }),
    createTrip('rte_luanda_lobito', 'completed', diesel, d3, { daysAgo: 14, cargo: 'Fuel products', cargoWeight: 22, notes: 'Diesel corridor delivery Luanda–Lobito.' }),
    createTrip('rte_luanda_huambo', 'completed', h2b, d2, { daysAgo: 18, cargo: 'Shipping containers', cargoWeight: 24, notes: 'Hydrogen XCIENT completed delivery.' }),

    // Completed (30-60 days) for trend charts
    createTrip('rte_luanda_huambo', 'completed', diesel, d3, { daysAgo: 28, cargo: 'Industrial equipment', cargoWeight: 23, notes: 'Diesel run for monthly trend.' }),
    createTrip('rte_huambo_luanda', 'completed', diesel, d3, { daysAgo: 35, cargo: 'Agricultural produce', cargoWeight: 21, returnJourney: false, notes: 'Diesel backhaul.' }),
    createTrip('rte_luanda_huambo', 'completed', h2a, d1, { daysAgo: 42, cargo: 'General merchandise', cargoWeight: 24, notes: 'Hydrogen run (monthly trend).' }),
    createTrip('rte_luanda_lobito', 'completed', diesel, d3, { daysAgo: 50, cargo: 'Fuel products', cargoWeight: 22, notes: 'Diesel Luanda–Lobito.' }),
    createTrip('rte_luanda_huambo', 'completed', h2b, d2, { daysAgo: 58, cargo: 'Construction materials', cargoWeight: 24, notes: 'Hydrogen run (monthly trend).' }),

    // Completed (60-90 days)
    createTrip('rte_luanda_huambo', 'completed', diesel, d3, { daysAgo: 65, cargo: 'Industrial equipment', cargoWeight: 24, notes: 'Diesel baseline (older period).' }),
    createTrip('rte_huambo_luanda', 'completed', diesel, d3, { daysAgo: 72, cargo: 'Agricultural produce', cargoWeight: 19, notes: 'Backhaul diesel.' }),
    createTrip('rte_luanda_huambo', 'completed', h2a, d1, { daysAgo: 80, cargo: 'Shipping containers', cargoWeight: 24, notes: 'Hydrogen baseline (older period).' }),
    createTrip('rte_luanda_lobito', 'completed', diesel, d3, { daysAgo: 88, cargo: 'Fuel products', cargoWeight: 21, notes: 'Diesel Luanda–Lobito (older period).' }),
  );

  return trips.sort(
    (a, b) => new Date(b.plannedDeparture).getTime() - new Date(a.plannedDeparture).getTime(),
  );
}

function buildRefuelEvents(trips: Trip[]): RefuelEvent[] {
  const events: RefuelEvent[] = [];
  for (const trip of trips) {
    if (!['completed', 'in_transit', 'delayed'].includes(trip.status)) continue;
    if (trip.dieselL > 0) {
      events.push({
        id: `rfe_${trip.id}_d`,
        organizationId: DEMO_ORG_ID,
        tripId: trip.id,
        energyType: 'diesel',
        quantity: trip.dieselL,
        unit: 'L',
        pricePerUnit: 265,
        stationId: 'sta_01',
        at: trip.actualDeparture ?? trip.plannedDeparture,
      });
    }
    if (trip.hydrogenKg > 0) {
      events.push({
        id: `rfe_${trip.id}_h`,
        organizationId: DEMO_ORG_ID,
        tripId: trip.id,
        energyType: 'hydrogen',
        quantity: trip.hydrogenKg,
        unit: 'kg',
        pricePerUnit: 6500,
        stationId: 'sta_10',
        at: trip.actualDeparture ?? trip.plannedDeparture,
      });
    }
  }
  return events;
}

function buildMaintenance(vehicles: Vehicle[]): MaintenanceRecord[] {
  const rows: Omit<MaintenanceRecord, 'organizationId'>[] = [
    {
      id: 'mnt_001',
      vehicleId: 'veh_001',
      type: 'inspection',
      description: 'Hydrogen system leak check and 350-bar tank inspection (XCIENT)',
      scheduledDate: daysFromNow(9),
      mileageKm: 68400,
      costAoa: 780_000,
      provider: 'Hyundai Angola Certified Workshop',
      status: 'scheduled',
      downtimeHours: 8,
      notes: 'Certified hydrogen technician required. Nominal storage 31.08 kg (7 tanks).',
    },
    {
      id: 'mnt_002',
      vehicleId: 'veh_001',
      type: 'preventive',
      description: 'Fuel-cell system service and filter check',
      scheduledDate: daysFromNow(30),
      mileageKm: 75000,
      costAoa: 1_150_000,
      provider: 'Hyundai Angola Certified Workshop',
      status: 'scheduled',
      downtimeHours: 10,
    },
    {
      id: 'mnt_003',
      vehicleId: 'veh_002',
      type: 'inspection',
      description: 'Hydrogen tank/valve inspection (XCIENT VH-002)',
      scheduledDate: daysFromNow(14),
      mileageKm: 31200,
      costAoa: 760_000,
      provider: 'Hyundai Angola Certified Workshop',
      status: 'scheduled',
      downtimeHours: 8,
      notes: 'Pre-trip corridor readiness check.',
    },
    {
      id: 'mnt_004',
      vehicleId: 'veh_003',
      type: 'preventive',
      description: 'Engine oil, filters and brake inspection (diesel XCIENT)',
      scheduledDate: daysAgo(5),
      completedDate: daysAgo(4),
      mileageKm: 128000,
      costAoa: 420_000,
      provider: 'Kwanza Service Bay',
      status: 'completed',
      downtimeHours: 6,
    },
    {
      id: 'mnt_005',
      vehicleId: 'veh_003',
      type: 'corrective',
      description: 'Tire replacement (rear axle) after corridor wear',
      scheduledDate: daysFromNow(7),
      mileageKm: 129500,
      costAoa: 380_000,
      provider: 'Kwanza Service Bay',
      status: 'scheduled',
      downtimeHours: 4,
    },
  ];
  return rows.map((row) => ({ ...row, organizationId: DEMO_ORG_ID }));
}

function baseDieselInput(): SimulationInput {
  return {
    vehicle: {
      name: 'Volvo FH16 750 — diesel articulated',
      powertrain: 'diesel',
      payloadCapacityT: 24,
      gvwT: 42,
      dieselConsumptionL100km: 31.5,
      hydrogenConsumptionKg100km: 0,
      dieselTankL: 600,
      hydrogenTankKg: 0,
      refuelDurationMin: 15,
      maxRangeKm: 1500,
      maintenanceCostPerKmAoa: 95,
    },
    cargo: {
      category: 'Construction materials',
      weightT: 30,
      refrigeration: false,
      loadingHours: 2,
      unloadingHours: 2,
    },
    route: {
      originName: 'Port of Luanda',
      destinationName: 'Huambo Distribution Warehouse (demo)',
      distanceKm: LUANDA_HUAMBO_DISTANCE_KM, // 595.3 km workbook baseline
      returnJourney: false,
      trips: 1,
      routeSource: 'demo',
    },
    energy: {
      dieselPriceAoaPerL: 265,
      hydrogenPriceAoaPerKg: 6500,
      dieselInitialLevelPct: 100,
      hydrogenInitialLevelPct: 100,
      reservePct: 0, // workbook min-top-up uses full-tank, zero reserve
      dieselTtwKgCo2PerL: 2.68,
      dieselWtwKgCo2PerL: 3.24,
      hydrogenWtwKgCo2PerKg: 2.4,
      hydrogenPathway: 'green',
      dieselReferenceL100km: 35.3, // 210 L / 595.3 km baseline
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

function hydrogenInput(): SimulationInput {
  const input = baseDieselInput();
  return {
    ...input,
    vehicle: {
      name: 'Hyundai XCIENT Fuel Cell — hydrogen articulated',
      powertrain: 'hydrogen',
      payloadCapacityT: 24,
      gvwT: 42,
      dieselConsumptionL100km: 0,
      hydrogenConsumptionKg100km: 8.0, // doc planning estimate (7.5–8.5 real world)
      dieselTankL: 0,
      hydrogenTankKg: 31.08, // 7 tanks, 350 bar (nominal)
      refuelDurationMin: 30,
      maxRangeKm: 389, // 31.08/8*100
      maintenanceCostPerKmAoa: 70,
    },
    cargo: { ...input.cargo, weightT: 24 },
    energy: { ...input.energy, hydrogenInitialLevelPct: 100, reservePct: 0 },
  };
}

function buildSimulations(): { simulations: SimulationRecord[]; scenarios: SavedScenario[] } {
  const dieselInput = baseDieselInput();
  const h2Input = hydrogenInput();
  const dieselResult: SimulationResult = calculateSimulation(dieselInput);
  const h2Result: SimulationResult = calculateSimulation(h2Input);
  const createdAt = daysAgo(6);
  const dieselOneWay: SimulationInput = { ...dieselInput, route: { ...dieselInput.route, returnJourney: false, trips: 1 } };
  const dieselOneWayResult = calculateSimulation(dieselOneWay);
  const h2Realistic: SimulationInput = { ...h2Input, conditions: { ...h2Input.conditions, roadCondition: 'moderate', traffic: 'medium', weather: 'rain' }, energy: { ...h2Input.energy, reservePct: 10 } };
  const h2RealisticResult = calculateSimulation(h2Realistic);
  const simulations: SimulationRecord[] = [
    {
      id: 'sim_demo_diesel',
      organizationId: DEMO_ORG_ID,
      name: 'Luanda–Huambo diesel baseline (doc, 24 t)',
      description:
        'Workbook baseline: 595.3 km, diesel reference 210–240 L/loaded trip (35.3–40.3 L/100km). Return journey, 24 t cargo (XCIENT class).',
      createdBy: 'usr_energy',
      createdAt,
      updatedAt: createdAt,
      input: dieselInput,
      result: dieselResult,
      tags: ['baseline', 'diesel', 'Luanda–Huambo', 'doc'],
    },
    {
      id: 'sim_demo_hydrogen',
      organizationId: DEMO_ORG_ID,
      name: 'Luanda–Huambo hydrogen XCIENT (doc, 24 t)',
      description:
        'Workbook baseline: 595.3 km, 8 kg H2/100 km => 47.624 kg/leg. Tank 31.08 kg (350 bar), min top-up 16.544 kg (full tank, 0 reserve). Electrolysis 50–55 kWh/kg.',
      createdBy: 'usr_energy',
      createdAt,
      updatedAt: createdAt,
      input: h2Input,
      result: h2Result,
      tags: ['hydrogen', 'Luanda–Huambo', 'doc', 'XCIENT'],
    },
    {
      id: 'sim_demo_diesel_oneway',
      organizationId: DEMO_ORG_ID,
      name: 'Luanda–Huambo diesel one-way (24 t)',
      description: 'One-way diesel run for operational planning and cost-per-leg comparison.',
      createdBy: 'usr_energy',
      createdAt: daysAgo(4),
      updatedAt: daysAgo(4),
      input: dieselOneWay,
      result: dieselOneWayResult,
      tags: ['diesel', 'one-way', 'Luanda–Huambo'],
    },
    {
      id: 'sim_demo_hydrogen_realistic',
      organizationId: DEMO_ORG_ID,
      name: 'Luanda–Huambo hydrogen realistic (reserve 10%)',
      description: 'Realistic conditions (moderate road/rain) with 10% reserve for planning sensitivity.',
      createdBy: 'usr_energy',
      createdAt: daysAgo(3),
      updatedAt: daysAgo(3),
      input: h2Realistic,
      result: h2RealisticResult,
      tags: ['hydrogen', 'realistic', 'sensitivity'],
    },
  ];

  const comparisonInput: FleetComparisonInput = {
    fleetSize: 5,
    tripsPerWeek: 1,
    distanceKm: LUANDA_HUAMBO_DISTANCE_KM,
    returnJourney: true,
    cargoWeightT: 24,
    workingWeeksPerYear: 48,
    dieselConsumptionL100km: 35.3,
    hydrogenConsumptionKg100km: 8.0,
    dieselPriceAoaPerL: 265,
    hydrogenPriceAoaPerKg: 6500,
    dieselMaintenanceAoaPerKm: 95,
    hydrogenMaintenanceAoaPerKm: 70,
    dieselTtwKgPerL: 2.68,
    dieselWtwKgPerL: 3.24,
    hydrogenWtwKgPerKg: 2.4,
    stationDailyCapacityKg: 400,
    truckRangeKm: 389,
    adoptionRatesPct: [0, 50, 100],
  };
  const transitionInput: TransitionInput = {
    fleetSize: 5,
    targetAdoptionPct: 100,
    annualKmPerVehicle: Math.round(LUANDA_HUAMBO_DISTANCE_KM * 2 * 52),
    dieselConsumptionL100km: 35.3,
    hydrogenConsumptionKg100km: 8.0,
    dieselPriceAoaPerL: 265,
    hydrogenPriceAoaPerKg: 6500,
    dieselTruckCostAoa: 185_000_000,
    hydrogenTruckCostAoa: 292_000_000,
    stationCapexAoa: 550_000_000,
    stationDailyCapacityKg: 400,
    years: 5,
    rampYears: 3,
    dieselMaintenanceAoaPerKm: 95,
    hydrogenMaintenanceAoaPerKm: 70,
    dieselTtwKgPerL: 2.68,
    dieselWtwKgPerL: 3.24,
    hydrogenWtwKgPerKg: 2.4,
  };
  const scenarios: SavedScenario[] = [
    {
      id: 'scn_demo_fleet',
      organizationId: DEMO_ORG_ID,
      name: 'Luanda–Huambo adoption 0/50/100% (doc baseline)',
      kind: 'fleet_comparison',
      inputs: comparisonInput as unknown as Record<string, unknown>,
      result: calculateFleetComparison(comparisonInput) as unknown as Record<string, unknown>,
      createdBy: 'usr_energy',
      createdAt: daysAgo(5),
    },
    {
      id: 'scn_demo_transition',
      organizationId: DEMO_ORG_ID,
      name: 'XCIENT transition plan (doc baseline)',
      kind: 'transition_plan',
      inputs: transitionInput as unknown as Record<string, unknown>,
      result: calculateTransitionPlan(transitionInput) as unknown as Record<string, unknown>,
      createdBy: 'usr_energy',
      createdAt: daysAgo(4),
    },
  ];
  return { simulations, scenarios };
}

function buildNotifications(
  drivers: Driver[],
  maintenance: MaintenanceRecord[],
  trips: Trip[],
): Notification[] {
  const delayed = trips.filter((t) => t.status === 'delayed');
  return [
    {
      id: 'ntf_001',
      organizationId: DEMO_ORG_ID,
      severity: 'warning',
      category: 'energy',
      title: 'Hydrogen corridor coverage gap',
      message:
        'No confirmed hydrogen station exists on the Luanda–Huambo corridor. Quibala/Luanda/Huambo hydrogen sites are proposed or simulated planning assumptions only.',
      createdAt: daysAgo(1, 9),
      read: false,
      link: '/infrastructure',
    },
    {
      id: 'ntf_002',
      organizationId: DEMO_ORG_ID,
      severity: 'critical',
      category: 'operations',
      title: 'Trip delayed near Quibala',
      message:
        delayed[0]?.notes ??
        'A trip on the Luanda–Huambo corridor is reporting a delay near Quibala (planned refuelling checkpoint).',
      createdAt: daysAgo(0, 7),
      read: false,
      link: '/trips',
    },
    {
      id: 'ntf_003',
      organizationId: DEMO_ORG_ID,
      severity: 'info',
      category: 'maintenance',
      title: 'XCIENT hydrogen inspection scheduled',
      message:
        'VH-001 (Hyundai XCIENT Fuel Cell) has a hydrogen system/tank inspection scheduled. Certified technician required.',
      createdAt: daysAgo(2, 7),
      read: false,
      link: '/maintenance',
    },
    {
      id: 'ntf_004',
      organizationId: DEMO_ORG_ID,
      severity: 'warning',
      category: 'compliance',
      title: 'Driver license renewal due',
      message:
        `${drivers.find(d=>d.id==='drv_02')?.fullName ?? 'A driver'} has a license expiring soon. Schedule renewal to avoid compliance risk.`,
      createdAt: daysAgo(3, 10),
      read: false,
      link: '/drivers',
    },
    {
      id: 'ntf_005',
      organizationId: DEMO_ORG_ID,
      severity: 'success',
      category: 'system',
      title: 'Diesel baseline simulation saved',
      message:
        'Diesel vs hydrogen comparison is available for the Luanda–Huambo corridor (doc baseline).',
      createdAt: daysAgo(5, 8),
      read: true,
      link: '/simulator',
    },
  ];
}

function buildReports(): Report[] {
  return [
    {
      id: 'rpt_001',
      organizationId: DEMO_ORG_ID,
      type: 'energy_consumption',
      title: 'Monthly energy consumption — Luanda–Huambo corridor',
      periodStart: daysAgo(30),
      periodEnd: daysAgo(0),
      generatedBy: 'usr_energy',
      createdAt: daysAgo(3),
      summary: 'Synthetic seed report used to demonstrate the report workspace.',
    },
    {
      id: 'rpt_002',
      organizationId: DEMO_ORG_ID,
      type: 'fleet_performance',
      title: 'Quarterly fleet performance',
      periodStart: daysAgo(90),
      periodEnd: daysAgo(0),
      generatedBy: 'usr_demo',
      createdAt: daysAgo(7),
      summary: 'Synthetic seed report used to demonstrate the report workspace.',
    },
  ];
}

export function buildSeedDatabase(): Database {
  const locations = buildLocations();
  const routes = buildRoutes(locations);
  const vehicles = buildVehicles();
  const drivers = buildDrivers(vehicles);
  const trips = buildTrips(vehicles, drivers, routes);
  const maintenance = buildMaintenance(vehicles);
  const { simulations, scenarios } = buildSimulations();
  return {
    meta: {
      version: SCHEMA_VERSION,
      seededAt: now(),
      dataMode: 'synthetic-demo',
    },
    organizations: [
      {
        id: DEMO_ORG_ID,
        name: 'Kwanza Logistics Angola, Lda.',
        slug: 'kwanza-logistics',
        country: 'Angola',
        currency: 'AOA',
        timezone: 'Africa/Luanda',
        industry: 'Heavy-duty logistics and distribution',
        plan: 'Enterprise demo',
        createdAt: daysAgo(240),
      },
    ],
    users: buildUsers(),
    vehicles,
    drivers,
    locations,
    routes,
    stations: buildStations(),
    trips,
    refuelEvents: buildRefuelEvents(trips),
    maintenance,
    simulations,
    scenarios,
    energyPrices: buildEnergyPrices(),
    emissionFactors: buildEmissionFactors(),
    notifications: buildNotifications(drivers, maintenance, trips),
    reports: buildReports(),
    auditLogs: [] as AuditLog[],
  };
}
