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
export const SCHEMA_VERSION = 3;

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
        'Primary demonstration corridor. Geometry retrieved from OSRM; the car travel time is not a truck operating average.',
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
    v('veh_001', 'VH-001', 'LD-42-19-AB', 'Volvo', 'FH16 750', 2022, 'Heavy-duty articulated', 'diesel', 32, 56, 284500, 600, 'L', 31.5, 'in_transit', loc(1), 185_000_000, daysAgo(1100), 'drv_01'),
    v('veh_002', 'VH-002', 'LD-18-22-CD', 'Scania', 'R500', 2021, 'Heavy-duty articulated', 'diesel', 30, 52, 285200, 500, 'L', 33, 'active', loc(12), 168_000_000, daysAgo(1300), 'drv_02'),
    v('veh_003', 'VH-003', 'HB-07-20-EF', 'Mercedes-Benz', 'Actros 2645', 2020, 'Heavy-duty articulated', 'diesel', 28, 50, 342100, 480, 'L', 34, 'active', loc(13), 152_000_000, daysAgo(1550), 'drv_03'),
    v('veh_004', 'VH-004', 'LD-55-23-GH', 'MAN', 'TGX 18.510', 2023, 'Heavy-duty articulated', 'diesel', 30, 52, 141800, 580, 'L', 32, 'in_transit', loc(5), 176_000_000, daysAgo(820), 'drv_04'),
    v('veh_005', 'VH-005', 'LD-31-21-IJ', 'Volvo', 'FMX 460', 2021, 'Tipper', 'diesel', 26, 48, 233000, 400, 'L', 38, 'maintenance', loc(11), 121_000_000, daysAgo(1200), 'drv_05', 'Cylinder head inspection in progress.'),
    v('veh_006', 'VH-006', 'HB-12-19-KL', 'Scania', 'G410', 2019, 'Rigid truck', 'diesel', 25, 46, 412600, 440, 'L', 36.5, 'idle', loc(13), 112_000_000, daysAgo(1900), 'drv_06'),
    v('veh_007', 'VH-007', 'LD-09-24-MN', 'Hyundai', 'XCIENT Fuel Cell', 2024, 'Heavy-duty articulated', 'hydrogen', 27, 51, 68400, 45, 'kg', 7.6, 'active', loc(11), 292_000_000, daysAgo(420), 'drv_07', 'Demo hydrogen fuel-cell tractor. Fuel figures are estimates.'),
    v('veh_008', 'VH-008', 'LD-10-24-OP', 'Hyundai', 'XCIENT Fuel Cell', 2024, 'Heavy-duty articulated', 'hydrogen', 27, 51, 81200, 45, 'kg', 7.4, 'in_transit', loc(1), 292_000_000, daysAgo(390), 'drv_08'),
    v('veh_009', 'VH-009', 'HB-03-25-QR', 'Nikola', 'Tre FCEV', 2025, 'Heavy-duty articulated', 'hydrogen', 28, 52, 32600, 70, 'kg', 7, 'active', loc(13), 318_000_000, daysAgo(210), 'drv_09'),
    v('veh_010', 'VH-010', 'LD-77-23-ST', 'Volvo', 'FH Electric Hybrid', 2023, 'Heavy-duty articulated', 'hybrid', 30, 52, 176400, 520, 'L', 27.5, 'active', loc(11), 205_000_000, daysAgo(760), 'drv_10', 'Diesel-electric hybrid; modelled with a 15% fuel saving.'),
    v('veh_011', 'VH-011', 'LD-66-22-UV', 'Mercedes-Benz', 'Actros 2545', 2022, 'Heavy-duty articulated', 'diesel', 28, 50, 201300, 480, 'L', 33.5, 'idle', loc(3), 158_000_000, daysAgo(980), 'drv_11'),
    v('veh_012', 'VH-012', 'LD-88-20-WX', 'MAN', 'TGS 33.440', 2020, 'Tipper', 'diesel', 24, 46, 388900, 400, 'L', 39, 'maintenance', loc(4), 108_000_000, daysAgo(1600), 'drv_12', 'Brake system and suspension service.'),
    v('veh_013', 'VH-013', 'HB-22-24-YZ', 'Hyundai', 'XCIENT Fuel Cell', 2024, 'Heavy-duty articulated', 'hydrogen', 27, 51, 95400, 45, 'kg', 7.5, 'active', loc(2), 292_000_000, daysAgo(350), undefined, 'Driver assignment pending.'),
    v('veh_014', 'VH-014', 'LD-15-18-AA', 'Volvo', 'FH12 420', 2018, 'Heavy-duty articulated', 'diesel', 28, 48, 689200, 520, 'L', 37, 'archived', loc(11), 74_000_000, daysAgo(2600), undefined, 'Retired from the operating fleet.'),
    v('veh_015', 'VH-015', 'LD-52-25-AB', 'Scania', '660S', 2025, 'Heavy-duty articulated', 'diesel', 32, 56, 42800, 600, 'L', 30.5, 'active', loc(1), 198_000_000, daysAgo(160), undefined, 'New unit awaiting permanent driver assignment.'),
    v('veh_016', 'VH-016', 'HB-44-23-CD', 'Hyundai', 'XCIENT Fuel Cell', 2023, 'Heavy-duty articulated', 'hydrogen', 27, 51, 112600, 45, 'kg', 7.4, 'active', loc(13), 278_000_000, daysAgo(650), undefined, 'Pooled hydrogen unit for central highlands operations.'),
    v('veh_017', 'VH-017', 'LD-71-24-EF', 'Isuzu', 'Giga 6x4', 2024, 'Rigid truck', 'diesel', 18, 36, 96200, 300, 'L', 29, 'idle', loc(2), 96_000_000, daysAgo(540), undefined),
    v('veh_018', 'VH-018', 'LD-33-21-GH', 'Renault Trucks', 'T520', 2021, 'Heavy-duty articulated', 'diesel', 30, 52, 267800, 520, 'L', 33, 'active', loc(12), 164_000_000, daysAgo(1350), undefined),
  ];
}

function buildDrivers(vehicles: Vehicle[]): Driver[] {
  const rows = [
    ['drv_01', 'DRV-001', 'José Kiala', 'DL-ANG-2019-0451', 'CE', 128, 168000, 'available', 4.8, 720],
    ['drv_02', 'DRV-002', 'Maria Fernanda dos Santos', 'DL-ANG-2020-0782', 'CE', 96, 124500, 'available', 4.7, 540],
    ['drv_03', 'DRV-003', 'António Cassoma', 'DL-ANG-2018-0310', 'CE', 164, 210800, 'available', 4.6, 1100],
    ['drv_04', 'DRV-004', 'Esperança Miguel', 'DL-ANG-2021-1120', 'CE', 72, 92600, 'on_trip', 4.9, 420],
    ['drv_05', 'DRV-005', 'Domingos Sebastião', 'DL-ANG-2017-0088', 'CE', 189, 246300, 'available', 4.3, 1400],
    ['drv_06', 'DRV-006', 'Isabel Nzinga', 'DL-ANG-2022-1402', 'CE', 41, 51200, 'off_duty', 4.5, 260],
    ['drv_07', 'DRV-007', 'Carlos Alberto', 'DL-ANG-2024-0231', 'CE', 18, 22400, 'available', 4.9, 90],
    ['drv_08', 'DRV-008', 'Manuel Chivinda', 'DL-ANG-2019-0674', 'CE', 88, 118900, 'on_trip', 4.6, 600],
    ['drv_09', 'DRV-009', 'Luísa Kambundo', 'DL-ANG-2023-0955', 'CE', 34, 38900, 'available', 4.8, 180],
    ['drv_10', 'DRV-010', 'Pedro Tchissola', 'DL-ANG-2020-0522', 'CE', 102, 131600, 'available', 4.4, 640],
    ['drv_11', 'DRV-011', 'Joana Miguel', 'DL-ANG-2022-1210', 'CE', 47, 58900, 'available', 4.7, 300],
    ['drv_12', 'DRV-012', 'Rui Baptista', 'DL-ANG-2024-0455', 'CE', 16, 19700, 'off_duty', 4.5, 85],
  ] as const;
  return rows.map((row, i) => ({
    id: row[0],
    organizationId: DEMO_ORG_ID,
    employeeId: row[1],
    fullName: row[2],
    licenseNumber: row[3],
    licenseCategory: row[4],
    licenseExpiry:
      i === 4 ? daysAgo(12) : i === 1 ? daysFromNow(21) : daysFromNow(300 + i * 30),
    phone: `+244 92${i + 1} 45${i} ${String(120 + i * 7).padStart(3, '0')}`,
    email: `${row[2].toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, '.')}@kwanza.ao`,
    vehicleId: vehicles.find((v) => v.assignedDriverId === row[0])?.id,
    availability: row[7],
    rating: row[8],
    totalTrips: row[5],
    totalKm: row[6],
    joinedAt: daysAgo(row[9]),
    notes: i === 4 ? 'Driving licence renewal overdue — compliance follow-up required.' : undefined,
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
    s('sta_01', 'Sonangol Port of Luanda', 'diesel', 'existing', -8.7865, 13.2325, 'Luanda', 120000, 'L', 30000, 265, '24 hours'),
    s('sta_02', 'Pumangol Viana', 'diesel', 'existing', -8.904, 13.371, 'Luanda', 80000, 'L', 20000, 268, '06:00–22:00'),
    s('sta_03', 'Sonangol Cacuaco', 'diesel', 'existing', -8.777, 13.367, 'Luanda', 50000, 'L', 15000, 266, '06:00–21:00'),
    s('sta_04', 'Sonangol Dondo', 'diesel', 'existing', -9.684, 14.434, 'Cuanza Norte', 45000, 'L', 12000, 270, '06:00–20:00'),
    s('sta_05', 'Pumangol Quibala', 'diesel', 'existing', -10.734, 14.984, 'Cuanza Sul', 30000, 'L', 8000, 274, '06:00–20:00'),
    s('sta_06', 'Sonangol Waku-Kungo', 'diesel', 'existing', -11.351, 15.121, 'Cuanza Sul', 35000, 'L', 9000, 276, '06:00–20:00'),
    s('sta_07', 'Pumangol Alto Hama', 'diesel', 'existing', -12.217, 15.534, 'Huambo', 20000, 'L', 6000, 279, '07:00–19:00'),
    s('sta_08', 'Sonangol Caála', 'diesel', 'existing', -12.851, 15.551, 'Huambo', 25000, 'L', 7000, 276, '06:00–20:00'),
    s('sta_09', 'Sonangol Huambo', 'diesel', 'existing', -12.776, 15.739, 'Huambo', 60000, 'L', 16000, 270, '24 hours'),
    s('sta_10', 'Luanda Green Hydrogen Hub', 'hydrogen', 'proposed', -8.8, 13.24, 'Luanda', 1200, 'kg', 600, 6200, 'Planned 24 hours', 'green', 'Pre-feasibility proposal only. Not an operational facility.'),
    s('sta_11', 'Dondo Industrial Hydrogen Node', 'hydrogen', 'proposed', -9.68, 14.44, 'Cuanza Norte', 800, 'kg', 400, 6500, 'Planned 06:00–20:00', 'green', 'Proposed node near industrial demand. Not operational.'),
    s('sta_12', 'Quibala Hydrogen Corridor Stop', 'hydrogen', 'simulated', -10.73, 14.99, 'Cuanza Sul', 400, 'kg', 200, 6800, 'Simulated', 'green', 'Simulation-only refuelling assumption for corridor studies.'),
    s('sta_13', 'Waku-Kungo Hydrogen Corridor Stop', 'hydrogen', 'simulated', -11.35, 15.12, 'Cuanza Sul', 400, 'kg', 200, 6800, 'Simulated', 'green', 'Simulation-only refuelling assumption for corridor studies.'),
    s('sta_14', 'Alto Hama Hydrogen Corridor Stop', 'hydrogen', 'simulated', -12.22, 15.53, 'Huambo', 300, 'kg', 150, 7000, 'Simulated', 'green', 'Simulation-only refuelling assumption for corridor studies.'),
    s('sta_15', 'Huambo Agricultural Hydrogen Depot', 'hydrogen', 'proposed', -12.79, 15.76, 'Huambo', 900, 'kg', 450, 6400, 'Planned 06:00–21:00', 'green', 'Proposed agricultural logistics hub supply point. Not operational.'),
    s('sta_16', 'Caála Hydrogen Service Point', 'hydrogen', 'simulated', -12.85, 15.55, 'Huambo', 250, 'kg', 120, 7100, 'Simulated', 'green', 'Simulation-only refuelling assumption.'),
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
  const activeVehicles = vehicles.filter((v) => v.status !== 'archived');
  const dieselVehicles = activeVehicles.filter((v) => v.energySource !== 'hydrogen');
  const hydrogenVehicles = activeVehicles.filter((v) => v.energySource === 'hydrogen');
  const routePool = [
    'rte_luanda_huambo',
    'rte_huambo_luanda',
    'rte_luanda_dondo',
    'rte_luanda_quibala',
    'rte_luanda_waku',
    'rte_huambo_waku',
    'rte_luanda_viana',
    'rte_huambo_caala',
  ];
  const cargoPool = [
    'Shipping containers',
    'Construction materials',
    'Agricultural produce',
    'Industrial equipment',
    'Packaged food',
    'Beverages',
    'Mining materials',
    'General merchandise',
  ];
  const trips: Trip[] = [];
  let counter = 1;

  const createTrip = (
    routeId: string,
    vehicle: Vehicle,
    driver: Driver,
    status: Trip['status'],
    departureOffsetDays: number,
    opts: {
      hoursAgo?: number;
      returnJourney?: boolean;
      cargo?: string;
      cargoWeight?: number;
      emptyReturn?: boolean;
      notes?: string;
    } = {},
  ): Trip => {
    const route = routes.find((r) => r.id === routeId)!;
    const cargoCategory = opts.cargo ?? pick(cargoPool);
    const cargoWeightT =
      opts.cargoWeight ??
      round(
        Math.min(
          vehicle.maxPayloadT,
          14 + rand() * (vehicle.maxPayloadT - 12),
        ),
        1,
      );
    const returnJourney = opts.returnJourney ?? false;
    const base = new Date();
    if (opts.hoursAgo !== undefined) {
      base.setTime(base.getTime() - opts.hoursAgo * 3600_000);
    } else {
      base.setTime(base.getTime() + departureOffsetDays * 86400_000);
      base.setUTCHours(8, 0, 0, 0);
    }
    const plannedDeparture = base.toISOString();
    const drivingHours = (route.distanceKm * (returnJourney ? 2 : 1)) / 58;
    const plannedArrival = addHours(
      plannedDeparture,
      Math.max(3, drivingHours + 3.5 + (returnJourney ? 2 : 0)),
    );
    const metrics = tripMetrics(
      vehicle,
      route.distanceKm,
      returnJourney,
      cargoWeightT,
      cargoCategory,
      {
        emptyReturn: opts.emptyReturn,
        revenueRate: routeId === 'rte_huambo_luanda' ? 72 : 88,
      },
    );
    const completed = status === 'completed';
    const inTransit = ['in_transit', 'delayed'].includes(status);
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
      actualDeparture: completed || inTransit ? addHours(plannedDeparture, round(rand() * 1.5, 1)) : undefined,
      actualArrival: completed
        ? addHours(plannedArrival, round(rand() * 4 - 1, 1))
        : undefined,
      status,
      distanceKm: route.distanceKm,
      returnJourney,
      ...metrics,
      onTime: completed ? rand() > 0.16 : true,
      emptyReturn: opts.emptyReturn ?? (returnJourney && rand() < 0.5),
      notes: opts.notes,
      createdBy: 'usr_ops',
      createdAt: addHours(plannedDeparture, -20),
      updatedAt: daysAgo(0, 6),
    };
  };

  // Historical completed trips spread across the last 90 days.
  for (let i = 0; i < 42; i++) {
    const routeId = routePool[i % routePool.length];
    const isH2 = i % 7 === 0;
    const vehicle = isH2 ? pick(hydrogenVehicles) : pick(dieselVehicles);
    const driver = pick(drivers);
    const returnJourney =
      routeId === 'rte_luanda_huambo' && i % 5 === 0;
    const agri = routeId === 'rte_huambo_luanda';
    trips.push(
      createTrip(routeId, vehicle, driver, 'completed', 0, {
        hoursAgo: 48 + i * 49 + Math.floor(rand() * 12),
        returnJourney,
        cargo: agri ? 'Agricultural produce' : undefined,
        cargoWeight: agri ? round(20 + rand() * 7, 1) : undefined,
        emptyReturn: routeId === 'rte_huambo_luanda' && i % 4 === 0,
      }),
    );
  }

  // Live operations.
  trips.push(
    createTrip('rte_luanda_huambo', vehicles[0], drivers[0], 'in_transit', 0, {
      hoursAgo: 9,
      cargo: 'Construction materials',
      cargoWeight: 30,
      notes: 'Northern corridor delivery for the Huambo distribution warehouse.',
    }),
    createTrip('rte_luanda_dondo', vehicles[3], drivers[3], 'in_transit', 0, {
      hoursAgo: 4,
      cargo: 'Packaged food',
      cargoWeight: 22,
    }),
    createTrip('rte_huambo_luanda', vehicles[7], drivers[7], 'delayed', 0, {
      hoursAgo: 26,
      cargo: 'Agricultural produce',
      cargoWeight: 24,
      notes: 'Delayed by 4 hours at Quibala due to a roadworks convoy.',
    }),
    createTrip('rte_luanda_waku', vehicles[8], drivers[8], 'delayed', 0, {
      hoursAgo: 20,
      cargo: 'Industrial equipment',
      cargoWeight: 26,
      notes: 'Ferry crossing delay reported by the driver.',
    }),
  );

  // Scheduled / assigned work.
  trips.push(
    createTrip('rte_luanda_huambo', vehicles[1], drivers[1], 'scheduled', 1, {
      cargo: 'Shipping containers',
      cargoWeight: 28,
    }),
    createTrip('rte_huambo_luanda', vehicles[9], drivers[9], 'scheduled', 2, {
      cargo: 'Agricultural produce',
      cargoWeight: 23,
    }),
    createTrip('rte_luanda_quibala', vehicles[14], drivers[4], 'scheduled', 3, {
      cargo: 'Beverages',
      cargoWeight: 25,
    }),
    createTrip('rte_luanda_dondo', vehicles[17], drivers[10], 'assigned', 2, {
      cargo: 'General merchandise',
      cargoWeight: 20,
    }),
    createTrip('rte_luanda_huambo', vehicles[2], drivers[2], 'draft', 4, {
      cargo: 'Construction materials',
      cargoWeight: 27,
      notes: 'Awaiting customer confirmation of loading slot.',
    }),
    createTrip('rte_huambo_caala', vehicles[16], drivers[2], 'cancelled', -1, {
      cargo: 'Beverages',
      cargoWeight: 12,
      notes: 'Cancelled by the customer on the day of departure.',
    }),
  );

  return trips.sort(
    (a, b) =>
      new Date(b.plannedDeparture).getTime() -
      new Date(a.plannedDeparture).getTime(),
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
      vehicleId: 'veh_005',
      type: 'corrective',
      description: 'Cylinder head gasket replacement and cooling-system pressure test',
      scheduledDate: daysAgo(4),
      mileageKm: 233000,
      costAoa: 4_850_000,
      provider: 'AutoMecânica Luanda',
      status: 'overdue',
      downtimeHours: 52,
      notes: 'Parts arrived late; vehicle unavailable for the Luanda–Dondo rotation.',
    },
    {
      id: 'mnt_002',
      vehicleId: 'veh_012',
      type: 'preventive',
      description: 'Brake system overhaul, suspension inspection and wheel alignment',
      scheduledDate: daysAgo(1),
      mileageKm: 388900,
      costAoa: 2_300_000,
      provider: 'Oficina Central Viana',
      status: 'in_progress',
      downtimeHours: 24,
    },
    {
      id: 'mnt_003',
      vehicleId: 'veh_001',
      type: 'preventive',
      description: '60,000 km service, oil and filters, brake wear check',
      scheduledDate: daysFromNow(6),
      mileageKm: 290000,
      costAoa: 1_450_000,
      provider: 'Volvo Angola Service',
      status: 'scheduled',
      downtimeHours: 10,
    },
    {
      id: 'mnt_004',
      vehicleId: 'veh_008',
      type: 'inspection',
      description: 'Annual safety inspection and hydrogen system leak check',
      scheduledDate: daysFromNow(9),
      mileageKm: 82000,
      costAoa: 780_000,
      provider: 'Hyundai Angola Certified Workshop',
      status: 'scheduled',
      downtimeHours: 8,
      notes: 'Certified hydrogen technician required.',
    },
    {
      id: 'mnt_005',
      vehicleId: 'veh_010',
      type: 'preventive',
      description: 'Hybrid battery cooling service and regenerative brake inspection',
      scheduledDate: daysFromNow(14),
      mileageKm: 180000,
      costAoa: 1_120_000,
      provider: 'Volvo Angola Service',
      status: 'scheduled',
      downtimeHours: 12,
    },
    {
      id: 'mnt_006',
      vehicleId: 'veh_003',
      type: 'corrective',
      description: 'Air compressor replacement',
      scheduledDate: daysAgo(22),
      completedDate: daysAgo(20),
      mileageKm: 338500,
      costAoa: 1_980_000,
      provider: 'Mercedes-Benz Luanda',
      status: 'completed',
      downtimeHours: 28,
    },
    {
      id: 'mnt_007',
      vehicleId: 'veh_006',
      type: 'preventive',
      description: 'Driveline inspection and tyre rotation',
      scheduledDate: daysAgo(35),
      completedDate: daysAgo(34),
      mileageKm: 408000,
      costAoa: 640_000,
      provider: 'Oficina Central Viana',
      status: 'completed',
      downtimeHours: 9,
    },
    {
      id: 'mnt_008',
      vehicleId: 'veh_013',
      type: 'inspection',
      description: 'Hydrogen tank inspection and pressure regulator calibration',
      scheduledDate: daysAgo(8),
      completedDate: daysAgo(8),
      mileageKm: 95000,
      costAoa: 860_000,
      provider: 'Hyundai Angola Certified Workshop',
      status: 'completed',
      downtimeHours: 6,
    },
    {
      id: 'mnt_009',
      vehicleId: 'veh_017',
      type: 'preventive',
      description: '90,000 km service and refrigeration unit check',
      scheduledDate: daysFromNow(3),
      mileageKm: 100000,
      costAoa: 720_000,
      provider: 'Isuzu Angola',
      status: 'scheduled',
      downtimeHours: 7,
    },
    {
      id: 'mnt_010',
      vehicleId: 'veh_004',
      type: 'inspection',
      description: 'Insurance-linked vehicle condition inspection',
      scheduledDate: daysAgo(2),
      mileageKm: 142000,
      costAoa: 240_000,
      provider: 'Angola Fleet Inspections',
      status: 'overdue',
      downtimeHours: 3,
    },
  ];
  return rows.map((row) => ({ ...row, organizationId: DEMO_ORG_ID }));
}

function baseDieselInput(): SimulationInput {
  return {
    vehicle: {
      name: 'Volvo FH16 750 — diesel articulated',
      powertrain: 'diesel',
      payloadCapacityT: 32,
      gvwT: 56,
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
      distanceKm: 604.8,
      returnJourney: false,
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
      dieselReferenceL100km: 34.7,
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
      payloadCapacityT: 27,
      gvwT: 51,
      dieselConsumptionL100km: 0,
      hydrogenConsumptionKg100km: 7.2,
      dieselTankL: 0,
      hydrogenTankKg: 45,
      refuelDurationMin: 20,
      maxRangeKm: 500,
      maintenanceCostPerKmAoa: 70,
    },
    cargo: { ...input.cargo, weightT: 26 },
    energy: { ...input.energy, hydrogenInitialLevelPct: 90 },
  };
}

function buildSimulations(): { simulations: SimulationRecord[]; scenarios: SavedScenario[] } {
  const dieselInput = baseDieselInput();
  const h2Input = hydrogenInput();
  const dieselResult: SimulationResult = calculateSimulation(dieselInput);
  const h2Result: SimulationResult = calculateSimulation(h2Input);
  const createdAt = daysAgo(6);
  const simulations: SimulationRecord[] = [
    {
      id: 'sim_demo_diesel',
      organizationId: DEMO_ORG_ID,
      name: 'Luanda–Huambo diesel baseline (30 t)',
      description:
        'Primary demonstration scenario: heavy-duty diesel articulated truck carrying 30 t from the Port of Luanda to the Huambo distribution warehouse.',
      createdBy: 'usr_energy',
      createdAt,
      updatedAt: createdAt,
      input: dieselInput,
      result: dieselResult,
      tags: ['baseline', 'diesel', 'Luanda–Huambo'],
    },
    {
      id: 'sim_demo_hydrogen',
      organizationId: DEMO_ORG_ID,
      name: 'Luanda–Huambo hydrogen fuel cell (26 t)',
      description:
        'Hydrogen fuel-cell comparison on the same corridor. Refuelling availability is an assumption, not operational reality.',
      createdBy: 'usr_energy',
      createdAt,
      updatedAt: createdAt,
      input: h2Input,
      result: h2Result,
      tags: ['hydrogen', 'Luanda–Huambo', 'comparison'],
    },
  ];

  const comparisonInput: FleetComparisonInput = {
    fleetSize: 18,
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
    adoptionRatesPct: [0, 30, 50, 100],
  };
  const transitionInput: TransitionInput = {
    fleetSize: 18,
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
  };
  const scenarios: SavedScenario[] = [
    {
      id: 'scn_demo_fleet',
      organizationId: DEMO_ORG_ID,
      name: 'Fleet adoption 0/30/50/100% — Luanda–Huambo',
      kind: 'fleet_comparison',
      inputs: comparisonInput as unknown as Record<string, unknown>,
      result: calculateFleetComparison(comparisonInput) as unknown as Record<string, unknown>,
      createdBy: 'usr_energy',
      createdAt: daysAgo(5),
    },
    {
      id: 'scn_demo_transition',
      organizationId: DEMO_ORG_ID,
      name: '50% hydrogen transition — 5-year ramp',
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
  const expiredDriver = drivers.find((d) => new Date(d.licenseExpiry) < new Date());
  const overdue = maintenance.filter((m) => m.status === 'overdue');
  const delayed = trips.filter((t) => t.status === 'delayed');
  return [
    {
      id: 'ntf_001',
      organizationId: DEMO_ORG_ID,
      severity: 'critical',
      category: 'compliance',
      title: 'Driving licence expired',
      message: expiredDriver
        ? `${expiredDriver.fullName}'s licence expired on ${new Date(expiredDriver.licenseExpiry).toLocaleDateString('en-GB')}. Reassign or suspend driving duties.`
        : 'A driver licence has expired.',
      createdAt: daysAgo(1, 6),
      read: false,
      link: '/drivers',
    },
    {
      id: 'ntf_002',
      organizationId: DEMO_ORG_ID,
      severity: 'warning',
      category: 'maintenance',
      title: 'Overdue maintenance',
      message:
        overdue.length > 0
          ? `${overdue.length} maintenance record(s) are overdue, including vehicle VH-005.`
          : 'No overdue maintenance.',
      createdAt: daysAgo(2, 7),
      read: false,
      link: '/maintenance',
    },
    {
      id: 'ntf_003',
      organizationId: DEMO_ORG_ID,
      severity: 'warning',
      category: 'energy',
      title: 'Hydrogen corridor coverage gap',
      message:
        'No confirmed hydrogen station exists on the Luanda–Huambo corridor. All corridor hydrogen stops are proposed or simulated.',
      createdAt: daysAgo(1, 9),
      read: false,
      link: '/infrastructure',
    },
    {
      id: 'ntf_004',
      organizationId: DEMO_ORG_ID,
      severity: 'info',
      category: 'operations',
      title: 'Trip delayed near Quibala',
      message:
        delayed[0]?.notes ??
        'A trip on the Luanda–Huambo corridor is reporting a delay.',
      createdAt: daysAgo(0, 7),
      read: false,
      link: '/trips',
    },
    {
      id: 'ntf_005',
      organizationId: DEMO_ORG_ID,
      severity: 'success',
      category: 'energy',
      title: 'Hydrogen operations avoided emissions',
      message:
        'Hydrogen trips in the last 30 days avoided an estimated 3.4 t CO₂ tank-to-wheel versus the diesel reference. Well-to-wheel savings are lower.',
      createdAt: daysAgo(3, 8),
      read: true,
      link: '/analytics',
    },
    {
      id: 'ntf_006',
      organizationId: DEMO_ORG_ID,
      severity: 'warning',
      category: 'compliance',
      title: 'Insurance renewals due',
      message:
        'Two vehicles have insurance renewals within the next 30 days. Review the fleet compliance list.',
      createdAt: daysAgo(4, 10),
      read: true,
      link: '/fleet',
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
