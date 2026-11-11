import { BadRequestException } from "@nestjs/common";

export type ScoringMethod = "THRESHOLD" | "RANK";

export interface ThresholdScoringConfig {
  problemsPerPoint: number; // Positive integer > 0
  pointsPerUnit: number;    // Non-negative integer >= 0
}

export interface RankRule {
  minRank: number; // Positive integer >= 1
  maxRank: number; // Positive integer >= minRank
  points: number;  // Non-negative integer >= 0
}

export interface ActivityScoringConfig {
  method: ScoringMethod;
  threshold?: ThresholdScoringConfig;
  rankRules?: RankRule[];
  version: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface ScoringRulesSettings {
  sheet?: ActivityScoringConfig;
  contest?: ActivityScoringConfig;
  errors?: {
    sheet?: string;
    contest?: string;
  };
}

export const DEFAULT_SHEET_SCORING_CONFIG: ActivityScoringConfig = {
  method: "THRESHOLD",
  threshold: {
    problemsPerPoint: 5,
    pointsPerUnit: 1,
  },
  rankRules: [],
  version: 1,
};

export const DEFAULT_CONTEST_SCORING_CONFIG: ActivityScoringConfig = {
  method: "RANK",
  threshold: {
    problemsPerPoint: 1,
    pointsPerUnit: 100,
  },
  rankRules: [
    { minRank: 1, maxRank: 1, points: 10 },
    { minRank: 2, maxRank: 2, points: 7 },
    { minRank: 3, maxRank: 3, points: 5 },
  ],
  version: 1,
};

/**
 * Validates an ActivityScoringConfig and throws BadRequestException if invalid.
 */
export function validateScoringConfig(config: ActivityScoringConfig, context = "Scoring config"): void {
  if (!config || typeof config !== "object") {
    throw new BadRequestException(`${context} must be an object.`);
  }

  if (config.method !== "THRESHOLD" && config.method !== "RANK") {
    throw new BadRequestException(`${context} method must be either 'THRESHOLD' or 'RANK'. Received: '${config.method}'.`);
  }

  if (config.method === "THRESHOLD") {
    if (!config.threshold || typeof config.threshold !== "object") {
      throw new BadRequestException(`${context} requires a valid 'threshold' object.`);
    }

    const { problemsPerPoint, pointsPerUnit } = config.threshold;

    if (
      problemsPerPoint === undefined ||
      problemsPerPoint === null ||
      !Number.isFinite(problemsPerPoint) ||
      !Number.isInteger(problemsPerPoint) ||
      problemsPerPoint <= 0
    ) {
      throw new BadRequestException(
        `${context}: problemsPerPoint must be a positive integer greater than 0. Received: ${problemsPerPoint}.`
      );
    }

    if (
      pointsPerUnit === undefined ||
      pointsPerUnit === null ||
      !Number.isFinite(pointsPerUnit) ||
      !Number.isInteger(pointsPerUnit) ||
      pointsPerUnit < 0
    ) {
      throw new BadRequestException(
        `${context}: pointsPerUnit must be a valid non-negative integer. Received: ${pointsPerUnit}.`
      );
    }
  }

  if (config.method === "RANK") {
    if (!Array.isArray(config.rankRules)) {
      throw new BadRequestException(`${context} requires a 'rankRules' array.`);
    }

    // Sort rules by minRank ascending
    const sorted = [...config.rankRules].sort((a, b) => a.minRank - b.minRank);

    for (let i = 0; i < sorted.length; i++) {
      const r = sorted[i];

      if (
        r.minRank === undefined ||
        !Number.isFinite(r.minRank) ||
        !Number.isInteger(r.minRank) ||
        r.minRank < 1
      ) {
        throw new BadRequestException(`${context}: Rank rule minRank must be a positive integer >= 1. Received: ${r.minRank}.`);
      }

      if (
        r.maxRank === undefined ||
        !Number.isFinite(r.maxRank) ||
        !Number.isInteger(r.maxRank) ||
        r.maxRank < 1
      ) {
        throw new BadRequestException(`${context}: Rank rule maxRank must be a positive integer >= 1. Received: ${r.maxRank}.`);
      }

      if (r.minRank > r.maxRank) {
        throw new BadRequestException(
          `${context}: Invalid rank range [${r.minRank} - ${r.maxRank}]. Minimum rank cannot exceed maximum rank.`
        );
      }

      if (
        r.points === undefined ||
        !Number.isFinite(r.points) ||
        !Number.isInteger(r.points) ||
        r.points < 0
      ) {
        throw new BadRequestException(`${context}: Rank rule points must be a non-negative integer. Received: ${r.points}.`);
      }

      // Check overlap with previous rule
      if (i > 0) {
        const prev = sorted[i - 1];
        if (r.minRank <= prev.maxRank) {
          if (r.minRank === r.maxRank && prev.minRank === prev.maxRank && r.minRank === prev.minRank) {
            throw new BadRequestException(`${context}: Duplicate exact rank rule found for rank ${r.minRank}.`);
          }
          throw new BadRequestException(
            `${context}: Overlapping rank rules detected: [${prev.minRank}-${prev.maxRank}] overlaps with [${r.minRank}-${r.maxRank}].`
          );
        }
      }
    }
  }
}

/**
 * Normalizes and sorts rank rules for deterministic persistence and display.
 */
export function normalizeScoringConfig(config: ActivityScoringConfig): ActivityScoringConfig {
  validateScoringConfig(config);

  if (config.method === "RANK" && Array.isArray(config.rankRules)) {
    const sortedRules = [...config.rankRules]
      .map((r) => ({
        minRank: Math.trunc(r.minRank),
        maxRank: Math.trunc(r.maxRank),
        points: Math.trunc(r.points),
      }))
      .sort((a, b) => a.minRank - b.minRank);

    return {
      ...config,
      rankRules: sortedRules,
    };
  }

  if (config.method === "THRESHOLD" && config.threshold) {
    return {
      ...config,
      threshold: {
        problemsPerPoint: Math.trunc(config.threshold.problemsPerPoint),
        pointsPerUnit: Math.trunc(config.threshold.pointsPerUnit),
      },
    };
  }

  return config;
}

/**
 * Calculates awarded points for a single result row using the provided configuration.
 */
export function calculateRowPoints(
  data: {
    solvedCount?: number | null;
    rank?: number | null;
    score?: number | null;
  },
  config: ActivityScoringConfig,
  scoreAsPoints = false
): {
  points: number;
  formula: string;
  missingField?: string;
} {
  // If explicitly overridden as direct score mode
  if (scoreAsPoints) {
    if (data.score === null || data.score === undefined || !Number.isFinite(data.score)) {
      return {
        points: 0,
        formula: "Direct Score as Points",
        missingField: "score",
      };
    }
    return {
      points: Math.max(0, Math.round(data.score)),
      formula: `Direct score: ${data.score}`,
    };
  }

  if (config.method === "THRESHOLD") {
    const threshold = config.threshold || DEFAULT_SHEET_SCORING_CONFIG.threshold!;
    const ppp = threshold.problemsPerPoint;
    const ppu = threshold.pointsPerUnit;

    if (
      data.solvedCount === null ||
      data.solvedCount === undefined ||
      !Number.isFinite(data.solvedCount) ||
      data.solvedCount < 0
    ) {
      return {
        points: 0,
        formula: `floor(solved / ${ppp}) * ${ppu}`,
        missingField: "solved_count",
      };
    }

    const solved = Math.floor(data.solvedCount);
    const completeUnits = Math.floor(solved / ppp);
    const points = completeUnits * ppu;

    return {
      points: Math.max(0, points),
      formula: `floor(${solved} / ${ppp}) * ${ppu} = ${points} pts`,
    };
  }

  if (config.method === "RANK") {
    const rules = config.rankRules || [];

    if (
      data.rank === null ||
      data.rank === undefined ||
      !Number.isFinite(data.rank) ||
      data.rank < 1
    ) {
      // Missing or invalid rank awards 0 points according to policy (never rank 1)
      return {
        points: 0,
        formula: "Rank-based scoring (No rank data: 0 pts)",
        missingField: "rank",
      };
    }

    const rank = Math.floor(data.rank);
    const matchingRule = rules.find((r) => rank >= r.minRank && rank <= r.maxRank);

    if (matchingRule) {
      const rangeLabel =
        matchingRule.minRank === matchingRule.maxRank
          ? `Rank ${matchingRule.minRank}`
          : `Ranks ${matchingRule.minRank}-${matchingRule.maxRank}`;

      return {
        points: matchingRule.points,
        formula: `${rangeLabel} awards ${matchingRule.points} pts`,
      };
    }

    return {
      points: 0,
      formula: `Rank ${rank} (unranked range: 0 pts)`,
    };
  }

  return { points: 0, formula: "Unknown scoring method" };
}

/**
 * Returns a human-friendly formula description for display in headers and previews.
 */
export function formatFormulaDescription(config: ActivityScoringConfig, scoreAsPoints = false): string {
  if (scoreAsPoints) return "Direct score imported as points";

  if (config.method === "THRESHOLD") {
    const t = config.threshold || DEFAULT_SHEET_SCORING_CONFIG.threshold!;
    if (t.pointsPerUnit === 0) {
      return `Threshold rule: ${t.problemsPerPoint} problems per unit (awards 0 points)`;
    }
    return `floor(solved / ${t.problemsPerPoint}) × ${t.pointsPerUnit} points`;
  }

  if (config.method === "RANK") {
    const rules = config.rankRules || [];
    if (rules.length === 0) return "Rank-based scoring (No rules configured)";
    const parts = rules.slice(0, 3).map((r) =>
      r.minRank === r.maxRank
        ? `Rank ${r.minRank}: ${r.points}pts`
        : `Ranks ${r.minRank}-${r.maxRank}: ${r.points}pts`
    );
    if (rules.length > 3) parts.push(`+${rules.length - 3} more`);
    return parts.join(", ");
  }

  return "Standard scoring";
}
