import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { REPORT_TYPES } from './reports.service';

export class GenerateReportDto {
  @IsOptional()
  @IsIn(REPORT_TYPES)
  type?: (typeof REPORT_TYPES)[number];

  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  title?: string;

  @IsOptional()
  @IsBoolean()
  save?: boolean;
}
