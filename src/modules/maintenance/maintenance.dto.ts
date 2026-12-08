import {
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const MAINTENANCE_TYPES = ['preventive', 'corrective', 'inspection'] as const;
export const MAINTENANCE_STATUSES = [
  'scheduled',
  'in_progress',
  'completed',
  'overdue',
] as const;

export class CreateMaintenanceDto {
  @IsString()
  vehicleId: string;

  @IsIn(MAINTENANCE_TYPES)
  type: (typeof MAINTENANCE_TYPES)[number];

  @IsString()
  @MinLength(3)
  @MaxLength(300)
  description: string;

  @IsISO8601()
  scheduledDate: string;

  @IsNumber()
  @Min(0)
  mileageKm: number;

  @IsNumber()
  @Min(0)
  costAoa: number;

  @IsString()
  provider: string;

  @IsOptional()
  @IsIn(MAINTENANCE_STATUSES)
  status?: (typeof MAINTENANCE_STATUSES)[number];

  @IsOptional()
  @IsNumber()
  @Min(0)
  downtimeHours?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateMaintenanceDto {
  @IsOptional()
  @IsIn(MAINTENANCE_TYPES)
  type?: (typeof MAINTENANCE_TYPES)[number];

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsISO8601()
  scheduledDate?: string;

  @IsOptional()
  @IsISO8601()
  completedDate?: string;

  @IsOptional()
  @IsNumber()
  mileageKm?: number;

  @IsOptional()
  @IsNumber()
  costAoa?: number;

  @IsOptional()
  @IsString()
  provider?: string;

  @IsOptional()
  @IsIn(MAINTENANCE_STATUSES)
  status?: (typeof MAINTENANCE_STATUSES)[number];

  @IsOptional()
  @IsNumber()
  downtimeHours?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
