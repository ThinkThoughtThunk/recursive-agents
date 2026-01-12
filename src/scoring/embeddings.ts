/**
 * Semantic Embedding Support for K-node Activation
 *
 * Provides embedding-based similarity scoring for K-nodes.
 * Uses a simple TF-IDF approach as a baseline, with hooks for
 * external embedding providers (OpenAI, local models, etc.)
 */

import type { KNode, ActivationContext } from '../types/kline.js';

/**
 * Interface for embedding providers
 */
export interface EmbeddingProvider {
  /**
   * Generate an embedding vector for text
   */
  embed(text: string): Promise<number[]>;

  /**
   * Generate embeddings for multiple texts (batch)
   */
  embedBatch(texts: string[]): Promise<number[][]>;

  /**
   * Get the dimensionality of embeddings
   */
  dimensions(): number;
}

/**
 * Cosine similarity between two vectors
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) {
    return 0;
  }

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const magnitude = Math.sqrt(normA) * Math.sqrt(normB);
  if (magnitude === 0) {
    return 0;
  }

  return dotProduct / magnitude;
}

/**
 * Simple TF-IDF based embedding provider
 *
 * This is a baseline implementation that doesn't require external APIs.
 * For better results, use an external embedding provider.
 */
export class TfIdfEmbeddingProvider implements EmbeddingProvider {
  private vocabulary: Map<string, number> = new Map();
  private idf: Map<string, number> = new Map();
  private documentCount = 0;
  private vectorSize: number;

  constructor(vectorSize: number = 256) {
    this.vectorSize = vectorSize;
  }

  /**
   * Tokenize text into terms
   */
  private tokenize(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2);
  }

  /**
   * Hash a term to a vector index
   */
  private hashTerm(term: string): number {
    let hash = 0;
    for (let i = 0; i < term.length; i++) {
      hash = ((hash << 5) - hash + term.charCodeAt(i)) | 0;
    }
    return Math.abs(hash) % this.vectorSize;
  }

  /**
   * Build vocabulary and IDF from a corpus of documents
   */
  buildVocabulary(documents: string[]): void {
    const termDocCounts = new Map<string, number>();

    for (const doc of documents) {
      const terms = new Set(this.tokenize(doc));

      for (const term of terms) {
        if (!this.vocabulary.has(term)) {
          this.vocabulary.set(term, this.vocabulary.size);
        }
        termDocCounts.set(term, (termDocCounts.get(term) || 0) + 1);
      }
    }

    this.documentCount = documents.length;

    // Calculate IDF
    for (const [term, count] of termDocCounts) {
      this.idf.set(term, Math.log(this.documentCount / (count + 1)) + 1);
    }
  }

  /**
   * Generate TF-IDF embedding for text
   */
  async embed(text: string): Promise<number[]> {
    const vector = new Array(this.vectorSize).fill(0);
    const terms = this.tokenize(text);
    const termCounts = new Map<string, number>();

    // Calculate term frequencies
    for (const term of terms) {
      termCounts.set(term, (termCounts.get(term) || 0) + 1);
    }

    // Calculate TF-IDF and hash to vector
    for (const [term, count] of termCounts) {
      const tf = count / terms.length;
      const idf = this.idf.get(term) || 1;
      const tfidf = tf * idf;

      const index = this.hashTerm(term);
      vector[index] += tfidf;
    }

    // Normalize
    const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
    if (norm > 0) {
      for (let i = 0; i < vector.length; i++) {
        vector[i] /= norm;
      }
    }

    return vector;
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    return Promise.all(texts.map((t) => this.embed(t)));
  }

  dimensions(): number {
    return this.vectorSize;
  }
}

/**
 * Embedding cache for K-nodes
 */
export interface EmbeddingCache {
  /** K-node ID to embedding vector */
  embeddings: Record<string, number[]>;

  /** Last update timestamp */
  lastUpdated: string;

  /** Provider identifier */
  provider: string;

  /** Embedding dimensions */
  dimensions: number;
}

/**
 * Semantic scorer for K-node activation
 */
export class SemanticScorer {
  private provider: EmbeddingProvider;
  private cache: EmbeddingCache;

  constructor(provider: EmbeddingProvider) {
    this.provider = provider;
    this.cache = {
      embeddings: {},
      lastUpdated: new Date().toISOString(),
      provider: provider.constructor.name,
      dimensions: provider.dimensions(),
    };
  }

  /**
   * Get or compute embedding for a K-node
   */
  async getKNodeEmbedding(knode: KNode): Promise<number[]> {
    if (this.cache.embeddings[knode.id]) {
      return this.cache.embeddings[knode.id];
    }

    // Combine content, goal, and attached agents for embedding
    const text = `${knode.content} ${knode.goal} ${knode.kline.attached_agents.join(' ')}`;
    const embedding = await this.provider.embed(text);

    this.cache.embeddings[knode.id] = embedding;
    return embedding;
  }

  /**
   * Get embedding for task context
   */
  async getTaskEmbedding(context: ActivationContext): Promise<number[]> {
    if (context.taskEmbedding) {
      return context.taskEmbedding;
    }

    const text = `${context.taskDescription} ${context.taskKeywords.join(' ')}`;
    return this.provider.embed(text);
  }

  /**
   * Calculate semantic similarity between task and K-node
   */
  async calculateSimilarity(
    context: ActivationContext,
    knode: KNode
  ): Promise<number> {
    const taskEmbed = await this.getTaskEmbedding(context);
    const knodeEmbed = await this.getKNodeEmbedding(knode);

    return cosineSimilarity(taskEmbed, knodeEmbed);
  }

  /**
   * Score multiple K-nodes for semantic similarity
   */
  async scoreKNodes(
    context: ActivationContext,
    knodes: KNode[]
  ): Promise<Map<string, number>> {
    const taskEmbed = await this.getTaskEmbedding(context);
    const scores = new Map<string, number>();

    for (const knode of knodes) {
      const knodeEmbed = await this.getKNodeEmbedding(knode);
      scores.set(knode.id, cosineSimilarity(taskEmbed, knodeEmbed));
    }

    return scores;
  }

  /**
   * Build vocabulary from existing K-nodes (for TF-IDF provider)
   */
  async buildFromKNodes(knodes: KNode[]): Promise<void> {
    if (this.provider instanceof TfIdfEmbeddingProvider) {
      const documents = knodes.map(
        (k) => `${k.content} ${k.goal} ${k.kline.attached_agents.join(' ')}`
      );
      this.provider.buildVocabulary(documents);
    }
  }

  /**
   * Get the embedding cache
   */
  getCache(): EmbeddingCache {
    return this.cache;
  }

  /**
   * Load cache from saved state
   */
  loadCache(cache: EmbeddingCache): void {
    if (cache.dimensions === this.provider.dimensions()) {
      this.cache = cache;
    }
  }

  /**
   * Clear the embedding cache
   */
  clearCache(): void {
    this.cache.embeddings = {};
    this.cache.lastUpdated = new Date().toISOString();
  }
}

/**
 * Create a default semantic scorer with TF-IDF
 */
export function createDefaultScorer(vectorSize: number = 256): SemanticScorer {
  return new SemanticScorer(new TfIdfEmbeddingProvider(vectorSize));
}
