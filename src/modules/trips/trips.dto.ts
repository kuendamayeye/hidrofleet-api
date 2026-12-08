import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { TripStatus } from '../../common/types';

export const TRIP_STATUSES: TripStatus[] = [
  'draft',
  'scheduled',
  'assigned',
  'in_transit',
  'delayed',
  'completed',
  'cancelled',
];

export class CreateTripDto {
  @IsString()
  originId: string;

  @IsString()
  destinationId: string;

  @IsOptional()
  @IsString()
  routeId?: string;

  @IsString()
  vehicleId: string;

  @IsString()
  driverId: string;

  @IsString()
  cargoCategory: string;

  @IsNumber()
  @Min(0.1)
  cargoWeightT: number;

  @IsISO8601()
  plannedDeparture: string;

  @IsOptional()
  @IsISO8601()
  plannedArrival?: string;

  @IsOptional()
  @IsBoolean()
  returnJourney?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  revenueAoa?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  distanceKm?: number;

  @IsOptional()
  @IsIn(TRIP_STATUSES)
  status?: TripStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateTripDto {
  @IsOptional()
  @IsString()
  vehicleId?: string;

  @IsOptional()
  @IsString()
  driverId?: string;

  @IsOptional()
  @IsString()
  cargoCategory?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  cargoWeightT?: number;

  @IsOptional()
  @IsISO8601()
  plannedDeparture?: string;

  @IsOptional()
  @IsISO8601()
  plannedArrival?: string;

  @IsOptional()
  @IsBoolean()
  returnJourney?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  revenueAoa?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateTripStatusDto {
  @IsIn(TRIP_STATUSES)
  status: TripStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CreateRefuelDto {
  @IsIn(['diesel', 'hydrogen'])
  energyType: 'diesel' | 'hydrogen';

  @IsNumber()
  @Min(0.1)
  quantity: number;

  @IsNumber()
  @Min(0)
  pricePerUnit: number;

  @IsOptional()
  @IsString()
  stationId?: string;

  @IsOptional()
  @IsISO8601()
  at?: string;
}
