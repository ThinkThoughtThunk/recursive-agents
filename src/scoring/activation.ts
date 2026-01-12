/**
 * K-line Activation Scoring
 *
 * Determines which K-lines to activate based on:
 * - Semantic similarity (50%) - placeholder for Phase 3
 * - Tag matching (30%)
 * - Historical success score (20%)
 */

import type {
  KLineIndexEntry,
  ActivationScore,
  ActivationContext,
  ActivatedKLines,
  ActivationWeights,
} from '../types/kline.js';
import { KLINE_DEFAULTS } from '../types/kline.js';

/**
 * Extract keywords from a task description
 * Simple tokenization and filtering for Phase 1
 */
export function extractKeywords(text: string): string[] {
  // Common stop words to filter out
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
    .filter((word, index, arr) => arr.indexOf(word) === index); // dedupe
}

/**
 * Calculate Jaccard similarity between two sets
 */
function jaccardSimilarity(setA: Set<string>, setB: Set<string>): number {
  if (setA.size === 0 && setB.size === 0) {
    return 0;
  }

  const intersection = new Set([...setA].filter((x) => setB.has(x)));
  const union = new Set([...setA, ...setB]);

  return intersection.size / union.size;
}

/**
 * Calculate tag match score between task keywords and K-line tags
 */
export function calculateTagMatchScore(
  taskKeywords: string[],
  klineTags: string[]
): number {
  const taskSet = new Set(taskKeywords.map((k) => k.toLowerCase()));
  const tagSet = new Set(klineTags.map((t) => t.toLowerCase()));

  return jaccardSimilarity(taskSet, tagSet);
}

/**
 * Calculate semantic similarity score
 * Phase 1: Returns 0 (placeholder)
 * Phase 3: Will use embeddings
 */
export function calculateSemanticScore(
  _context: ActivationContext,
  _klineEntry: KLineIndexEntry,
  _klineContent?: string
): number {
  // Placeholder for Phase 3 implementation
  // Will compute cosine similarity between task embedding and K-line embedding
  return 0;
}

/**
 * Score a single K-line for activation
 */
export function scoreKLine(
  entry: KLineIndexEntry,
  context: ActivationContext,
  weights: ActivationWeights = KLINE_DEFAULTS.activationWeights
): ActivationScore {
  // Calculate individual scores
  const tagMatchScore = calculateTagMatchScore(context.taskKeywords, entry.tags);
  const semanticScore = calculateSemanticScore(context, entry);
  const successScore = entry.success_score;

  // Weighted combination
  const totalScore =
    weights.semantic * semanticScore +
    weights.tagMatch * tagMatchScore +
    weights.successScore * successScore;

  return {
    kline: entry,
    score: totalScore,
    breakdown: {
      semantic: semanticScore,
      tagMatch: tagMatchScore,
      successScore: successScore,
    },
  };
}

/**
 * Score and select K-lines for activation
 */
export function selectKLinesForActivation(
  entries: KLineIndexEntry[],
  context: ActivationContext,
  options: {
    maxKLines?: number;
    minScore?: number;
    weights?: ActivationWeights;
  } = {}
): ActivatedKLines {
  const {
    maxKLines = KLINE_DEFAULTS.maxActivatedKLines,
    minScore = KLINE_DEFAULTS.minActivationScore,
    weights = KLINE_DEFAULTS.activationWeights,
  } = options;

  // Score all K-lines
  const scores = entries.map((entry) => scoreKLine(entry, context, weights));

  // Filter by minimum score and sort by total score descending
  const qualified = scores
    .filter((s) => s.score >= minScore)
    .sort((a, b) => b.score - a.score);

  // Take top N
  const selected = qualified.slice(0, maxKLines);

  return {
    selected,
    totalConsidered: entries.length,
    scoreThreshold: minScore,
    maxKLines,
  };
}

/**
 * Create an activation context from a task description
 */
export function createActivationContext(taskDescription: string): ActivationContext {
  return {
    taskDescription,
    taskKeywords: extractKeywords(taskDescription),
    taskEmbedding: undefined, // Phase 3
  };
}

/**
 * Activation scoring with boosted weights for Phase 1 (no semantic)
 *
 * Since semantic scoring is a placeholder in Phase 1, we redistribute
 * the weights to tag matching and success score.
 */
export const PHASE1_WEIGHTS: ActivationWeights = {
  semantic: 0,
  tagMatch: 0.7,
  successScore: 0.3,
};

/**
 * Select K-lines using Phase 1 weights (tag-based only)
 */
export function selectKLinesPhase1(
  entries: KLineIndexEntry[],
  taskDescription: string,
  options: {
    maxKLines?: number;
    minScore?: number;
  } = {}
): ActivatedKLines {
  const context = createActivationContext(taskDescription);

  return selectKLinesForActivation(entries, context, {
    ...options,
    weights: PHASE1_WEIGHTS,
    // Lower threshold since we're missing semantic component
    minScore: options.minScore ?? 0.2,
  });
}
