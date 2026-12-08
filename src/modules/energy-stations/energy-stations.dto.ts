import {
  IsBoolean,
  IsIn,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const STATION_STATUSES = [
  'existing',
  'confirmed',
  'proposed',
  'simulated',
] as const;

export class CreateStationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsIn(['diesel', 'hydrogen'])
  energyType: 'diesel' | 'hydrogen';

  @IsIn(STATION_STATUSES)
  status: (typeof STATION_STATUSES)[number];

  @IsLatitude()
  lat: number;

  @IsLongitude()
  lng: number;

  @IsString()
  province: string;

  @IsNumber()
  @Min(0)
  storageCapacity: number;

  @IsIn(['L', 'kg'])
  capacityUnit: 'L' | 'kg';

  @IsNumber()
  @Min(0)
  dailyCapacity: number;

  @IsNumber()
  @Min(0)
  priceAoaPerUnit: number;

  @IsString()
  operatingHours: string;

  @IsOptional()
  @IsIn(['green', 'blue', 'grey'])
  hydrogenPathway?: 'green' | 'blue' | 'grey';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateStationDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsIn(['diesel', 'hydrogen'])
  energyType?: 'diesel' | 'hydrogen';

  @IsOptional()
  @IsIn(STATION_STATUSES)
  status?: (typeof STATION_STATUSES)[number];

  @IsOptional()
  @IsNumber()
  lat?: number;

  @IsOptional()
  @IsNumber()
  lng?: number;

  @IsOptional()
  @IsString()
  province?: string;

  @IsOptional()
  @IsNumber()
  storageCapacity?: number;

  @IsOptional()
  @IsIn(['L', 'kg'])
  capacityUnit?: 'L' | 'kg';

  @IsOptional()
  @IsNumber()
  dailyCapacity?: number;

  @IsOptional()
  @IsNumber()
  priceAoaPerUnit?: number;

  @IsOptional()
  @IsString()
  operatingHours?: string;

  @IsOptional()
  @IsIn(['green', 'blue', 'grey'])
  hydrogenPathway?: 'green' | 'blue' | 'grey';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class FeasibilityDto {
  @IsString()
  routeId: string;

  @IsNumber()
  @Min(1)
  tankKg: number;

  @IsNumber()
  @Min(0.1)
  consumptionKg100km: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  startLevelPct?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  reservePct?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  rangeKm?: number;

  @IsOptional()
  @IsBoolean()
  includeProposed?: boolean;
}
