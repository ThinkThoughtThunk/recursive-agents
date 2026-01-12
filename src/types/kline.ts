/**
 * K-node type definitions (V2 Architecture)
 *
 * Based on Minsky's K-line theory with proper K-node vs K-line distinction:
 * - K-node: A memory node containing an insight, linked to a goal
 * - K-line: The "wire" connecting a K-node to agents that were active
 *
 * Key principles implemented:
 * - Level Band Principle: K-lines span only intermediate hierarchy levels
 * - K-Recursion Principle: K-nodes can attach to other active K-nodes
 * - Agent hierarchy: Agents have levels (5=coordinator, 1=formatter)
 */

/**
 * Level band for K-line attachment
 * Determines which agent levels can be activated by this K-node
 */
export interface LevelBand {
  /** Minimum level (inclusive) */
  min: number;

  /** Maximum level (inclusive) */
  max: number;
}

/**
 * K-line structure - the "wire" connecting a K-node to agents
 */
export interface KLineAttachment {
  /** Agents that were active when this K-node was created */
  attached_agents: string[];

  /** Other K-nodes that were active (K-recursion principle) */
  attached_knodes: string[];

  /** Level band for activation filtering */
  level_band: LevelBand;
}

/**
 * Core K-node structure as stored in .knode.yaml files
 */
export interface KNode {
  /** Unique identifier for this K-node */
  id: string;

  /** Hierarchy level of this K-node (based on creating agent's level) */
  level: number;

  /** The goal being achieved when this insight was captured */
  goal: string;

  /** ISO timestamp when the K-node was created */
  created_at: string;

  /** Identifier of the agent that created this K-node */
  created_by: string;

  /** The actual insight content - injected into agent context when activated */
  content: string;

  /** K-line attachment information */
  kline: KLineAttachment;

  /** Per-agent success tracking (agent name -> score 0.0 to 1.0) */
  agent_success: Record<string, number>;

  /** Number of times this K-node has been activated */
  activation_count: number;

  /** ISO timestamp of last activation, or null if never activated */
  last_activated: string | null;
}

/**
 * Metadata for a K-node entry in the index file
 */
export interface KNodeIndexEntry {
  /** K-node ID (matches KNode.id) */
  id: string;

  /** Relative path from .klines/ directory */
  path: string;

  /** K-node's hierarchy level */
  level: number;

  /** Attached agents for quick filtering */
  attached_agents: string[];

  /** Level band for activation filtering */
  level_band: LevelBand;

  /** Per-agent success scores */
  agent_success: Record<string, number>;

  /** Total activation count */
  activation_count: number;
}

/**
 * Agent hierarchy definition
 */
export interface AgentHierarchy {
  /** Level to agent names mapping */
  levels: Record<number, string[]>;

  /** Default level band for new K-nodes */
  default_level_band: LevelBand;

  /** Agent descriptions for semantic matching */
  descriptions: Record<string, string>;
}

/**
 * Pruning configuration
 */
export interface PruningConfig {
  /** Remove K-nodes inactive for this many runs */
  max_inactive_runs: number;

  /** Remove K-nodes with avg success score below this threshold */
  min_success_score: number;

  /** Remove K-nodes activated many times but never correlating with success */
  max_activations_without_success: number;
}

/**
 * The main index file structure (.klines/index.yaml)
 */
export interface KNodeIndex {
  /** Schema version for future compatibility */
  version: number;

  /** ISO timestamp of last index update */
  last_updated: string;

  /** Total number of recursive runs completed */
  total_runs: number;

  /** All registered K-nodes */
  knodes: KNodeIndexEntry[];

  /** Pruning configuration */
  pruning: PruningConfig;
}

/**
 * Options for creating a new K-node
 */
export interface CreateKNodeOptions {
  /** Agent identifier creating the K-node */
  created_by: string;

  /** The goal being achieved */
  goal: string;

  /** The insight content */
  content: string;

  /** Active agents when insight was gained */
  active_agents: string[];

  /** Currently active K-nodes (for K-recursion) */
  active_knodes?: string[];

  /** Override the default level band */
  level_band?: LevelBand;
}

/**
 * Options for updating a K-node after activation
 */
export interface UpdateKNodeOptions {
  /** Increment activation count */
  incrementActivation?: boolean;

  /** Iteration quality for updating agent success scores (0.0 to 1.0) */
  iterationQuality?: number;

  /** Which agent to update success score for */
  forAgent?: string;

  /** Override last_activated timestamp */
  lastActivated?: string;
}

/**
 * Result of activation scoring for a single K-node
 */
export interface ActivationScore {
  /** The K-node being scored */
  knode: KNodeIndexEntry;

  /** Overall activation score (0.0 to 1.0) */
  score: number;

  /** Breakdown of score components */
  breakdown: {
    /** Semantic similarity component (0.0 to 1.0) */
    semantic: number;

    /** Agent match component (0.0 to 1.0) */
    agentMatch: number;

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

  /** The agent requesting activation */
  currentAgent?: string;

  /** The current agent's hierarchy level */
  currentLevel?: number;

  /** Optional: embedding vector for semantic search */
  taskEmbedding?: number[];

  /** Optional hierarchy for dynamic agent levels */
  hierarchy?: AgentHierarchy;
}

/**
 * Result of K-node selection for an agent
 */
export interface ActivatedKNodes {
  /** K-nodes selected for activation, with their scores */
  selected: ActivationScore[];

  /** Total K-nodes considered */
  totalConsidered: number;

  /** K-nodes filtered out by level band */
  filteredByLevel: number;

  /** Minimum score threshold used */
  scoreThreshold: number;

  /** Maximum K-nodes limit used */
  maxKNodes: number;
}

/**
 * Weights for activation scoring components
 */
export interface ActivationWeights {
  /** Weight for semantic similarity (0.0 to 1.0) */
  semantic: number;

  /** Weight for agent matching (0.0 to 1.0) */
  agentMatch: number;

  /** Weight for historical success score (0.0 to 1.0) */
  successScore: number;
}

/**
 * Default agent hierarchy
 */
export const DEFAULT_AGENT_HIERARCHY: AgentHierarchy = {
  levels: {
    5: ['coordinator'],
    4: ['architect', 'planner'],
    3: ['implementer', 'refactorer'],
    2: ['debugger', 'tester', 'reviewer'],
    1: ['formatter', 'linter'],
  },
  default_level_band: {
    min: 1,
    max: 4,
  },
  descriptions: {
    coordinator: 'High-level task decomposition and progress evaluation',
    architect: 'Architectural decisions, system design, patterns',
    planner: 'Planning implementation steps and strategies',
    implementer: 'Core feature implementation and coding',
    refactorer: 'Code simplification, cleanup, architecture improvements',
    debugger: 'Bug investigation, root cause analysis, fixes',
    tester: 'Test writing, validation, coverage',
    reviewer: 'Code review, quality checks',
    formatter: 'Code formatting, style consistency',
    linter: 'Static analysis, lint fixes',
  },
};

/**
 * Default values for the K-node system
 */
export const KNODE_DEFAULTS = {
  /** Default pruning configuration */
  pruning: {
    max_inactive_runs: 30,
    min_success_score: 0.2,
    max_activations_without_success: 10,
  } satisfies PruningConfig,

  /** Default index version */
  indexVersion: 2,

  /** Activation scoring weights (V2: semantic + agent match + success) */
  activationWeights: {
    semantic: 0.4,
    agentMatch: 0.3,
    successScore: 0.3,
  } as ActivationWeights,

  /** Minimum score for a K-node to be activated */
  minActivationScore: 0.4,

  /** Maximum K-nodes to activate per agent */
  maxActivatedKNodes: 5,

  /** Success score blending factor (weight of historical score) */
  successScoreBlendFactor: 0.8,

  /** Default initial success score for new agent attachments */
  initialSuccessScore: 0.5,
} as const;

/**
 * Get the level of an agent from the hierarchy
 */
export function getAgentLevel(
  agent: string,
  hierarchy: AgentHierarchy = DEFAULT_AGENT_HIERARCHY
): number {
  for (const [levelStr, agents] of Object.entries(hierarchy.levels)) {
    if (agents.includes(agent.toLowerCase())) {
      return parseInt(levelStr, 10);
    }
  }
  // Default to middle level if agent not found
  return 3;
}

/**
 * Calculate the level band for a new K-node based on the creating agent
 */
export function calculateLevelBand(
  creatorAgent: string,
  hierarchy: AgentHierarchy = DEFAULT_AGENT_HIERARCHY
): LevelBand {
  const creatorLevel = getAgentLevel(creatorAgent, hierarchy);

  return {
    // Reach down more than up (asymmetric)
    min: Math.max(1, creatorLevel - 2),
    max: Math.min(5, creatorLevel + 1),
  };
}

/**
 * Check if a level is within a level band
 */
export function isWithinLevelBand(level: number, band: LevelBand): boolean {
  return level >= band.min && level <= band.max;
}

/**
 * Filter agents by level band
 */
export function filterAgentsByLevelBand(
  agents: string[],
  band: LevelBand,
  hierarchy: AgentHierarchy = DEFAULT_AGENT_HIERARCHY
): string[] {
  return agents.filter((agent) => {
    const level = getAgentLevel(agent, hierarchy);
    return isWithinLevelBand(level, band);
  });
}
