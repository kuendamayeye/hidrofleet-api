import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CalculateSimulationDto {
  @IsObject()
  input: Record<string, unknown>;
}

export class SaveSimulationDto extends CalculateSimulationDto {
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(600)
  description?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  tags?: string[];
}

export class CreateScenarioDto {
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  name: string;

  @IsIn(['fleet_comparison', 'transition_plan'])
  kind: 'fleet_comparison' | 'transition_plan';

  @IsObject()
  inputs: Record<string, unknown>;
}
