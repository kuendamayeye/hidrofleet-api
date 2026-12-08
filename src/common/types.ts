export type Role =
  | 'administrator'
  | 'fleet_manager'
  | 'operations_manager'
  | 'energy_analyst'
  | 'viewer';

export type VehicleStatus =
  | 'active'
  | 'in_transit'
  | 'idle'
  | 'maintenance'
  | 'archived';

export type EnergySource = 'diesel' | 'hydrogen' | 'hybrid';

export type TripStatus =
  | 'draft'
  | 'scheduled'
  | 'assigned'
  | 'in_transit'
  | 'delayed'
  | 'completed'
  | 'cancelled';

export type LocationType =
  | 'port'
  | 'city'
  | 'depot'
  | 'warehouse'
  | 'industrial'
  | 'custom';

export type StationStatus = 'existing' | 'confirmed' | 'proposed' | 'simulated';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  country: string;
  currency: string;
  timezone: string;
  industry: string;
  plan: string;
  createdAt: string;
}

export interface User {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  role: Role;
  organizationId: string;
  jobTitle?: string;
  phone?: string;
  active: boolean;
  createdAt: string;
  lastLoginAt?: string;
  resetToken?: string;
  resetTokenExpires?: string;
}

export type SafeUser = Omit<User, 'passwordHash' | 'resetToken' | 'resetTokenExpires'>;

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  organizationId: string;
  fullName: string;
}

export interface Vehicle {
  id: string;
  organizationId: string;
  code: string;
  plate: string;
  manufacturer: string;
  model: string;
  year: number;
  category: string;
  energySource: EnergySource;
  maxPayloadT: number;
  gcwT: number;
  mileageKm: number;
  tankCapacity: number;
  tankUnit: 'L' | 'kg';
  avgConsumption: number;
  status: VehicleStatus;
  assignedDriverId?: string;
  locationId: string;
  acquisitionCostAoa: number;
  acquiredAt: string;
  insuranceExpiry?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
}

export interface Driver {
  id: string;
  organizationId: string;
  employeeId: string;
  fullName: string;
  licenseNumber: string;
  licenseCategory: string;
  licenseExpiry: string;
  phone: string;
  email: string;
  vehicleId?: string;
  availability: 'available' | 'on_trip' | 'off_duty';
  rating: number;
  totalTrips: number;
  totalKm: number;
  joinedAt: string;
  notes?: string;
}

export interface Location {
  id: string;
  organizationId: string | null;
  name: string;
  province: string;
  type: LocationType;
  lat: number;
  lng: number;
  description: string;
  isReference: boolean;
  createdAt: string;
}

export interface Route {
  id: string;
  organizationId: string;
  name: string;
  originId: string;
  destinationId: string;
  waypointIds: string[];
  distanceKm: number;
  durationHours: number;
  source: 'osrm' | 'demo' | 'estimated' | 'manual';
  geometry: [number, number][];
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface EnergyStation {
  id: string;
  organizationId: string;
  name: string;
  energyType: 'diesel' | 'hydrogen';
  status: StationStatus;
  lat: number;
  lng: number;
  province: string;
  storageCapacity: number;
  capacityUnit: 'L' | 'kg';
  dailyCapacity: number;
  priceAoaPerUnit: number;
  operatingHours: string;
  hydrogenPathway?: 'green' | 'blue' | 'grey';
  notes?: string;
  createdAt: string;
}

export interface Trip {
  id: string;
  organizationId: string;
  ref: string;
  originId: string;
  destinationId: string;
  routeId?: string;
  vehicleId: string;
  driverId: string;
  cargoCategory: string;
  cargoWeightT: number;
  plannedDeparture: string;
  plannedArrival: string;
  actualDeparture?: string;
  actualArrival?: string;
  status: TripStatus;
  distanceKm: number;
  returnJourney: boolean;
  dieselL: number;
  hydrogenKg: number;
  energyCostAoa: number;
  operatingCostAoa: number;
  revenueAoa: number;
  co2TtwKg: number;
  co2WtwKg: number;
  onTime: boolean;
  emptyReturn: boolean;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface RefuelEvent {
  id: string;
  organizationId: string;
  tripId: string;
  energyType: 'diesel' | 'hydrogen';
  quantity: number;
  unit: 'L' | 'kg';
  pricePerUnit: number;
  stationId?: string;
  at: string;
}

export interface MaintenanceRecord {
  id: string;
  organizationId: string;
  vehicleId: string;
  type: 'preventive' | 'corrective' | 'inspection';
  description: string;
  scheduledDate: string;
  completedDate?: string;
  mileageKm: number;
  costAoa: number;
  provider: string;
  status: 'scheduled' | 'in_progress' | 'completed' | 'overdue';
  downtimeHours: number;
  notes?: string;
}

export interface EnergyPrice {
  id: string;
  organizationId: string;
  energyType: 'diesel' | 'hydrogen';
  priceAoaPerUnit: number;
  unit: 'L' | 'kg';
  effectiveDate: string;
  source: string;
  isAssumption: boolean;
}

export interface EmissionFactor {
  id: string;
  fuelType: 'diesel_ttw' | 'diesel_wtw' | 'hydrogen_ttw' | 'hydrogen_green_wtw' | 'hydrogen_blue_wtw' | 'hydrogen_grey_wtw';
  label: string;
  factorKgCo2ePerUnit: number;
  unit: 'L' | 'kg';
  source: string;
  isAssumption: boolean;
}

export interface Notification {
  id: string;
  organizationId: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
  category: 'maintenance' | 'compliance' | 'operations' | 'energy' | 'system';
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
  link?: string;
}

export interface Report {
  id: string;
  organizationId: string;
  type: string;
  title: string;
  periodStart: string;
  periodEnd: string;
  generatedBy: string;
  createdAt: string;
  summary: string;
}

export interface AuditLog {
  id: string;
  organizationId: string;
  userId: string;
  action: string;
  entity: string;
  entityId: string;
  at: string;
}

export interface Database {
  meta: { version: number; seededAt: string; dataMode: string };
  organizations: Organization[];
  users: User[];
  vehicles: Vehicle[];
  drivers: Driver[];
  locations: Location[];
  routes: Route[];
  stations: EnergyStation[];
  trips: Trip[];
  refuelEvents: RefuelEvent[];
  maintenance: MaintenanceRecord[];
  simulations: SimulationRecord[];
  scenarios: SavedScenario[];
  energyPrices: EnergyPrice[];
  emissionFactors: EmissionFactor[];
  notifications: Notification[];
  reports: Report[];
  auditLogs: AuditLog[];
}

export interface SimulationRecord {
  id: string;
  organizationId: string;
  name: string;
  description?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  input: import('./simulation.types').SimulationInput;
  result: import('./simulation.types').SimulationResult;
  tags: string[];
}

export interface SavedScenario {
  id: string;
  organizationId: string;
  name: string;
  kind: 'fleet_comparison' | 'transition_plan';
  inputs: Record<string, unknown>;
  result: Record<string, unknown>;
  createdBy: string;
  createdAt: string;
}

export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}
