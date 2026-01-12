/**
 * K-node Activation Scoring (V2 Architecture)
 *
 * Determines which K-nodes to activate based on:
 * - Level band filtering (must match current agent's level)
 * - Semantic similarity (40%)
 * - Agent matching (30%)
 * - Historical success score (30%)
 *
 * Implements Minsky's Level Band Principle:
 * - K-nodes only activate for agents within their level band
 * - Prevents over-generalization (too high) and over-specification (too low)
 */

import type {
  KNodeIndexEntry,
  ActivationScore,
  ActivationContext,
  ActivatedKNodes,
  ActivationWeights,
  AgentHierarchy,
} from '../types/kline.js';
import {
  KNODE_DEFAULTS,
  isWithinLevelBand,
  getAgentLevel,
} from '../types/kline.js';

/**
 * Extract keywords from a task description
 * Simple tokenization and filtering
 */
export function extractKeywords(text: string): string[] {
  const stopWords = new Set([
    'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
    'of', 'with', 'by', 'from', 'as', 'is', 'was', 'are', 'were', 'been',
    'be', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
    'could', 'should', 'may', 'might', 'must', 'shall', 'can', 'need',
    'this', 'that', 'these', 'those', 'i', 'you', 'he', 'she', 'it',
    'we', 'they', 'what', 'which', 'who', 'when', 'where', 'why', 'how',
    'all', 'each', 'every', 'both', 'few', 'more', 'most', 'other',
    'some', 'such', 'no', 'not', 'only', 'own', 'same', 'so', 'than',
    'too', 'very', 'just', 'also', 'now', 'here', 'there', 'then',
    'over', 'under', 'again', 'further', 'once', 'into', 'through',
    'during', 'before', 'after', 'above', 'below', 'between', 'out',
    'off', 'down', 'up', 'about', 'any', 'its', 'your', 'our', 'their',
  ]);

  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !stopWords.has(word))
    .filter((word, index, arr) => arr.indexOf(word) === index);
}

/**
 * Calculate agent match score
 *
 * Returns 1.0 if current agent is in attached_agents
 * Returns 0.5 if current agent is at same level as any attached agent
 * Returns 0.0 otherwise
 */
export function calculateAgentMatchScore(
  currentAgent: string | undefined,
  attachedAgents: string[],
  hierarchy?: AgentHierarchy
): number {
  if (!currentAgent || attachedAgents.length === 0) {
    return 0;
  }

  const currentAgentLower = currentAgent.toLowerCase();

  // Direct match
  if (attachedAgents.map((a) => a.toLowerCase()).includes(currentAgentLower)) {
    return 1.0;
  }

  // Check for level similarity
  const currentLevel = getAgentLevel(currentAgent, hierarchy);
  for (const attached of attachedAgents) {
    const attachedLevel = getAgentLevel(attached, hierarchy);
    if (Math.abs(currentLevel - attachedLevel) <= 1) {
      return 0.5; // Adjacent level
    }
  }

  return 0;
}

/**
 * Get success score for a specific agent from K-node
 */
export function getAgentSuccessScore(
  knode: KNodeIndexEntry,
  currentAgent: string | undefined,
  hierarchy?: AgentHierarchy
): number {
  if (!currentAgent) {
    // Return average if no agent specified
    const scores = Object.values(knode.agent_success);
    return scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 0.5;
  }

  const agentLower = currentAgent.toLowerCase();

  // Direct match
  if (knode.agent_success[agentLower] !== undefined) {
    return knode.agent_success[agentLower];
  }

  // Try to find similar agent
  for (const [agent, score] of Object.entries(knode.agent_success)) {
    if (getAgentLevel(agent, hierarchy) === getAgentLevel(currentAgent, hierarchy)) {
      return score;
    }
  }

  return KNODE_DEFAULTS.initialSuccessScore;
}

/**
 * Score a single K-node for activation (V2)
 */
export function scoreKNode(
  entry: KNodeIndexEntry,
  context: ActivationContext,
  weights: ActivationWeights = KNODE_DEFAULTS.activationWeights,
  precomputedSemanticScore?: number
): ActivationScore {
  // Calculate individual scores
  const agentMatchScore = calculateAgentMatchScore(
    context.currentAgent,
    entry.attached_agents,
    context.hierarchy
  );
  const semanticScore = precomputedSemanticScore ?? 0;
  const successScore = getAgentSuccessScore(entry, context.currentAgent, context.hierarchy);

  // Weighted combination
  const totalScore =
    weights.semantic * semanticScore +
    weights.agentMatch * agentMatchScore +
    weights.successScore * successScore;

  return {
    knode: entry,
    score: totalScore,
    breakdown: {
      semantic: semanticScore,
      agentMatch: agentMatchScore,
      successScore: successScore,
    },
  };
}

/**
 * Filter K-nodes by level band (Level Band Principle)
 */
export function filterByLevelBand(
  entries: KNodeIndexEntry[],
  currentLevel: number | undefined
): { filtered: KNodeIndexEntry[]; excluded: number } {
  if (currentLevel === undefined) {
    return { filtered: entries, excluded: 0 };
  }

  const filtered = entries.filter((entry) =>
    isWithinLevelBand(currentLevel, entry.level_band)
  );

  return {
    filtered,
    excluded: entries.length - filtered.length,
  };
}

/**
 * Score and select K-nodes for activation (V2)
 */
export function selectKNodesForActivation(
  entries: KNodeIndexEntry[],
  context: ActivationContext,
  options: {
    maxKNodes?: number;
    minScore?: number;
    weights?: ActivationWeights;
    semanticScores?: Map<string, number>;
  } = {}
): ActivatedKNodes {
  const {
    maxKNodes = KNODE_DEFAULTS.maxActivatedKNodes,
    minScore = KNODE_DEFAULTS.minActivationScore,
    weights = KNODE_DEFAULTS.activationWeights,
    semanticScores,
  } = options;

  // Step 1: Filter by level band (Level Band Principle)
  const { filtered, excluded } = filterByLevelBand(entries, context.currentLevel);

  // Step 2: Score remaining K-nodes
  const scores = filtered.map((entry) =>
    scoreKNode(entry, context, weights, semanticScores?.get(entry.id))
  );

  // Step 3: Filter by minimum score and sort
  const qualified = scores
    .filter((s) => s.score >= minScore)
    .sort((a, b) => b.score - a.score);

  // Step 4: Take top N
  const selected = qualified.slice(0, maxKNodes);

  return {
    selected,
    totalConsidered: entries.length,
    filteredByLevel: excluded,
    scoreThreshold: minScore,
    maxKNodes,
  };
}

/**
 * Create an activation context from a task description (V2)
 */
export function createActivationContext(
  taskDescription: string,
  currentAgent?: string,
  currentLevel?: number,
  hierarchy?: AgentHierarchy
): ActivationContext {
  return {
    taskDescription,
    taskKeywords: extractKeywords(taskDescription),
    currentAgent,
    currentLevel: currentLevel ?? (currentAgent ? getAgentLevel(currentAgent, hierarchy) : undefined),
    taskEmbedding: undefined,
    hierarchy,
  };
}

/**
 * Weights with no semantic component (for when semantic scorer not available)
 */
export const V2_NO_SEMANTIC_WEIGHTS: ActivationWeights = {
  semantic: 0,
  agentMatch: 0.5,
  successScore: 0.5,
};

/**
 * Select K-nodes without semantic scoring
 */
export function selectKNodesBasic(
  entries: KNodeIndexEntry[],
  taskDescription: string,
  currentAgent?: string,
  options: {
    maxKNodes?: number;
    minScore?: number;
    currentLevel?: number;
    hierarchy?: AgentHierarchy;
  } = {}
): ActivatedKNodes {
  const context = createActivationContext(
    taskDescription,
    currentAgent,
    options.currentLevel,
    options.hierarchy
  );

  return selectKNodesForActivation(entries, context, {
    ...options,
    weights: V2_NO_SEMANTIC_WEIGHTS,
    minScore: options.minScore ?? 0.2,
  });
}
