/**
 * K-line type definitions
 *
 * Based on Minsky's K-line theory: a K-line is a "wire-like structure"
 * that captures the mental state when a problem is solved or insight gained.
 * Activating a K-line later "arouses" the associated agents, recreating
 * a mental state conducive to solving similar problems.
 */

/**
 * Core K-line structure as stored in .kline.yaml files
 */
export interface KLine {
  /** Unique identifier for this K-line */
  id: string;

  /** ISO timestamp when the K-line was created */
  created: string;

  /** Identifier of the agent that created this K-line */
  created_by: string;

  /** Number of times this K-line has been activated */
  activation_count: number;

  /**
   * Success score (0.0 to 1.0) indicating correlation with positive outcomes.
   * Updated via exponential moving average after each activation.
   */
  success_score: number;

  /** ISO timestamp of last activation, or null if never activated */
  last_activated: string | null;

  /**
   * Names of "agents" (approaches, mental models, strategies) that were
   * active when this K-line was created.
   */
  active_agents: string[];

  /** Tags for keyword-based matching */
  tags: string[];

  /** Conceptual phrases for semantic matching */
  concepts: string[];

  /**
   * The actual insight content. This is injected into agent context
   * when the K-line is activated.
   */
  content: string;
}

/**
 * Metadata for a K-line entry in the index file
 */
export interface KLineIndexEntry {
  /** K-line ID (matches KLine.id) */
  id: string;

  /** Relative path from .klines/ directory */
  path: string;

  /** Cached tags for fast filtering */
  tags: string[];

  /** Current success score */
  success_score: number;

  /** Total activation count */
  activation_count: number;
}

/**
 * Pruning configuration
 */
export interface PruningConfig {
  /** Remove K-lines inactive for this many runs */
  max_inactive_runs: number;

  /** Remove K-lines with success score below this threshold */
  min_success_score: number;

  /** Remove K-lines activated many times but never correlating with success */
  max_activations_without_success: number;
}

/**
 * The main index file structure (.klines/index.yaml)
 */
export interface KLineIndex {
  /** Schema version for future compatibility */
  version: number;

  /** ISO timestamp of last index update */
  last_updated: string;

  /** Total number of recursive runs completed */
  total_runs: number;

  /** All registered K-lines */
  klines: KLineIndexEntry[];

  /** Pruning configuration */
  pruning: PruningConfig;
}

/**
 * Options for creating a new K-line
 */
export interface CreateKLineOptions {
  /** Agent identifier creating the K-line */
  created_by: string;

  /** Active agents/approaches when insight was gained */
  active_agents?: string[];

  /** Tags for matching */
  tags: string[];

  /** Conceptual phrases for semantic matching */
  concepts?: string[];

  /** The insight content */
  content: string;
}

/**
 * Options for updating a K-line after activation
 */
export interface UpdateKLineOptions {
  /** Increment activation count */
  incrementActivation?: boolean;

  /** New success score (will be blended with existing) */
  iterationQuality?: number;

  /** Override last_activated timestamp */
  lastActivated?: string;
}

/**
 * Result of activation scoring for a single K-line
 */
export interface ActivationScore {
  /** The K-line being scored */
  kline: KLineIndexEntry;

  /** Overall activation score (0.0 to 1.0) */
  score: number;

  /** Breakdown of score components */
  breakdown: {
    /** Semantic similarity component (0.0 to 1.0) */
    semantic: number;

    /** Tag match component (0.0 to 1.0) */
    tagMatch: number;

    /** Historical success component (0.0 to 1.0) */
    successScore: number;
  };
}

/**
 * Context provided to activation scoring
 */
export interface ActivationContext {
  /** The current task description */
  taskDescription: string;

  /** Keywords extracted from the task */
  taskKeywords: string[];

  /** Optional: embedding vector for semantic search */
  taskEmbedding?: number[];
}

/**
 * Result of K-line selection for an agent
 */
export interface ActivatedKLines {
  /** K-lines selected for activation, with their scores */
  selected: ActivationScore[];

  /** Total K-lines considered */
  totalConsidered: number;

  /** Minimum score threshold used */
  scoreThreshold: number;

  /** Maximum K-lines limit used */
  maxKLines: number;
}

/**
 * Weights for activation scoring components
 */
export interface ActivationWeights {
  /** Weight for semantic similarity (0.0 to 1.0) */
  semantic: number;

  /** Weight for tag matching (0.0 to 1.0) */
  tagMatch: number;

  /** Weight for historical success score (0.0 to 1.0) */
  successScore: number;
}

/**
 * Default values for the K-line system
 */
export const KLINE_DEFAULTS = {
  /** Default pruning configuration */
  pruning: {
    max_inactive_runs: 30,
    min_success_score: 0.2,
    max_activations_without_success: 10,
  } satisfies PruningConfig,

  /** Default index version */
  indexVersion: 1,

  /** Activation scoring weights */
  activationWeights: {
    semantic: 0.5,
    tagMatch: 0.3,
    successScore: 0.2,
  } as ActivationWeights,

  /** Minimum score for a K-line to be activated */
  minActivationScore: 0.4,

  /** Maximum K-lines to activate per agent */
  maxActivatedKLines: 10,

  /** Success score blending factor (weight of historical score) */
  successScoreBlendFactor: 0.8,
} as const;
