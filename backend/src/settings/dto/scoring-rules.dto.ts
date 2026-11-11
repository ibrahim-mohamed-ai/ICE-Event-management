import { IsArray, IsEnum, IsInt, IsNotEmpty, IsNumber, IsOptional, IsPositive, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";

export class ThresholdScoringDto {
  @IsInt({ message: "problemsPerPoint must be an integer" })
  @IsPositive({ message: "problemsPerPoint must be greater than 0" })
  problemsPerPoint: number;

  @IsInt({ message: "pointsPerUnit must be an integer" })
  @Min(0, { message: "pointsPerUnit must be greater than or equal to 0" })
  pointsPerUnit: number;
}

export class RankRuleDto {
  @IsInt({ message: "minRank must be an integer" })
  @Min(1, { message: "minRank must be at least 1" })
  minRank: number;

  @IsInt({ message: "maxRank must be an integer" })
  @Min(1, { message: "maxRank must be at least 1" })
  maxRank: number;

  @IsInt({ message: "points must be an integer" })
  @Min(0, { message: "points must be at least 0" })
  points: number;
}

export class ActivityScoringConfigDto {
  @IsEnum(["THRESHOLD", "RANK"], { message: "method must be THRESHOLD or RANK" })
  method: "THRESHOLD" | "RANK";

  @IsOptional()
  @ValidateNested()
  @Type(() => ThresholdScoringDto)
  threshold?: ThresholdScoringDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RankRuleDto)
  rankRules?: RankRuleDto[];
}

export class UpdateScoringRulesDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => ActivityScoringConfigDto)
  sheet?: ActivityScoringConfigDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ActivityScoringConfigDto)
  contest?: ActivityScoringConfigDto;
}

export class PreviewScoringDto {
  @IsEnum(["THRESHOLD", "RANK"])
  method: "THRESHOLD" | "RANK";

  @IsOptional()
  @ValidateNested()
  @Type(() => ThresholdScoringDto)
  threshold?: ThresholdScoringDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RankRuleDto)
  rankRules?: RankRuleDto[];

  @IsOptional()
  @IsArray()
  sampleValues?: number[];
}
