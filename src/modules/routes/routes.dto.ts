import {
  IsArray,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class EstimateRouteDto {
  @IsString()
  originId: string;

  @IsString()
  destinationId: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  waypointIds?: string[];
}

export class CreateRouteDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsString()
  originId: string;

  @IsString()
  destinationId: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  waypointIds?: string[];

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  distanceKm?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  durationHours?: number;

  @IsOptional()
  @IsIn(['osrm', 'demo', 'estimated', 'manual'])
  source?: 'osrm' | 'demo' | 'estimated' | 'manual';

  @IsOptional()
  @IsArray()
  geometry?: [number, number][];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class UpdateRouteDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  distanceKm?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  durationHours?: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}
