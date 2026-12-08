import {
  IsIn,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export const LOCATION_TYPES = [
  'port',
  'city',
  'depot',
  'warehouse',
  'industrial',
  'custom',
] as const;

export class CreateLocationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsString()
  @MinLength(2)
  @MaxLength(60)
  province: string;

  @IsIn(LOCATION_TYPES)
  type: (typeof LOCATION_TYPES)[number];

  @IsLatitude()
  lat: number;

  @IsLongitude()
  lng: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;
}
