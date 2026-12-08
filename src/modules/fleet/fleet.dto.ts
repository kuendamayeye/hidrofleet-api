import {
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const ENERGY_SOURCES = ['diesel', 'hydrogen', 'hybrid'] as const;
export const VEHICLE_STATUSES = [
  'active',
  'in_transit',
  'idle',
  'maintenance',
  'archived',
] as const;

export class CreateVehicleDto {
  @IsString()
  @MinLength(2)
  @MaxLength(20)
  code: string;

  @IsString()
  @MinLength(3)
  @MaxLength(20)
  plate: string;

  @IsString()
  @MinLength(2)
  manufacturer: string;

  @IsString()
  @MinLength(1)
  model: string;

  @IsNumber()
  @Min(1980)
  @Max(2030)
  year: number;

  @IsString()
  category: string;

  @IsIn(ENERGY_SOURCES)
  energySource: (typeof ENERGY_SOURCES)[number];

  @IsNumber()
  @Min(1)
  maxPayloadT: number;

  @IsNumber()
  @Min(1)
  gcwT: number;

  @IsNumber()
  @Min(0)
  mileageKm: number;

  @IsNumber()
  @Min(0)
  tankCapacity: number;

  @IsIn(['L', 'kg'])
  tankUnit: 'L' | 'kg';

  @IsNumber()
  @Min(0)
  avgConsumption: number;

  @IsIn(VEHICLE_STATUSES)
  status: (typeof VEHICLE_STATUSES)[number];

  @IsOptional()
  @IsString()
  assignedDriverId?: string;

  @IsString()
  locationId: string;

  @IsNumber()
  @Min(0)
  acquisitionCostAoa: number;

  @IsISO8601()
  acquiredAt: string;

  @IsOptional()
  @IsISO8601()
  insuranceExpiry?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateVehicleDto {
  @IsOptional()
  @IsString()
  plate?: string;

  @IsOptional()
  @IsString()
  manufacturer?: string;

  @IsOptional()
  @IsString()
  model?: string;

  @IsOptional()
  @IsNumber()
  year?: number;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsIn(ENERGY_SOURCES)
  energySource?: (typeof ENERGY_SOURCES)[number];

  @IsOptional()
  @IsNumber()
  maxPayloadT?: number;

  @IsOptional()
  @IsNumber()
  gcwT?: number;

  @IsOptional()
  @IsNumber()
  mileageKm?: number;

  @IsOptional()
  @IsNumber()
  tankCapacity?: number;

  @IsOptional()
  @IsIn(['L', 'kg'])
  tankUnit?: 'L' | 'kg';

  @IsOptional()
  @IsNumber()
  avgConsumption?: number;

  @IsOptional()
  @IsIn(VEHICLE_STATUSES)
  status?: (typeof VEHICLE_STATUSES)[number];

  @IsOptional()
  @IsString()
  assignedDriverId?: string | null;

  @IsOptional()
  @IsString()
  locationId?: string;

  @IsOptional()
  @IsNumber()
  acquisitionCostAoa?: number;

  @IsOptional()
  @IsISO8601()
  insuranceExpiry?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class ImportVehiclesDto {
  @IsOptional()
  vehicles?: CreateVehicleDto[];

  @IsOptional()
  rows?: CreateVehicleDto[];
}
