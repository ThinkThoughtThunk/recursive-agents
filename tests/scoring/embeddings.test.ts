import { describe, it, expect } from 'vitest';
import {
  cosineSimilarity,
  TfIdfEmbeddingProvider,
  SemanticScorer,
  createDefaultScorer,
} from '../../src/scoring/embeddings.js';
import type { KNode, ActivationContext } from '../../src/types/kline.js';

function createMockKNode(
  id: string,
  content: string,
  goal: string = 'Test goal'
): KNode {
  return {
    id,
    level: 3,
    goal,
    created_at: new Date().toISOString(),
    created_by: 'test',
    content,
    kline: {
      attached_agents: [],
      attached_knodes: [],
      level_band: { min: 1, max: 4 },
    },
    agent_success: {},
    activation_count: 0,
    last_activated: null,
  };
}

describe('Semantic Embeddings', () => {
  describe('cosineSimilarity', () => {
    it('should return 1 for identical vectors', () => {
      const v = [1, 2, 3, 4, 5];
      expect(cosineSimilarity(v, v)).toBeCloseTo(1);
    });

    it('should return 0 for orthogonal vectors', () => {
      const a = [1, 0, 0];
      const b = [0, 1, 0];
      expect(cosineSimilarity(a, b)).toBeCloseTo(0);
    });

    it('should return -1 for opposite vectors', () => {
      const a = [1, 2, 3];
      const b = [-1, -2, -3];
      expect(cosineSimilarity(a, b)).toBeCloseTo(-1);
    });

    it('should handle zero vectors', () => {
      const zero = [0, 0, 0];
      const v = [1, 2, 3];
      expect(cosineSimilarity(zero, v)).toBe(0);
      expect(cosineSimilarity(v, zero)).toBe(0);
      expect(cosineSimilarity(zero, zero)).toBe(0);
    });

    it('should return 0 for empty vectors', () => {
      expect(cosineSimilarity([], [])).toBe(0);
    });

    it('should return 0 for mismatched lengths', () => {
      expect(cosineSimilarity([1, 2], [1, 2, 3])).toBe(0);
    });

    it('should compute similarity for real vectors', () => {
      const a = [0.5, 0.5, 0.5, 0.5];
      const b = [0.4, 0.6, 0.5, 0.5];
      const similarity = cosineSimilarity(a, b);
      expect(similarity).toBeGreaterThan(0.9);
      expect(similarity).toBeLessThan(1);
    });
  });

  describe('TfIdfEmbeddingProvider', () => {
    it('should generate embeddings of correct dimension', async () => {
      const provider = new TfIdfEmbeddingProvider(128);
      const embedding = await provider.embed('test document');

      expect(embedding.length).toBe(128);
      expect(provider.dimensions()).toBe(128);
    });

    it('should generate normalized embeddings', async () => {
      const provider = new TfIdfEmbeddingProvider(64);
      const embedding = await provider.embed('test document with multiple words');

      const norm = Math.sqrt(embedding.reduce((sum, v) => sum + v * v, 0));
      expect(norm).toBeCloseTo(1, 5);
    });

    it('should produce similar embeddings for similar text', async () => {
      const provider = new TfIdfEmbeddingProvider(256);

      provider.buildVocabulary([
        'authentication tokens jwt security',
        'api client http requests',
        'database queries sql postgres',
      ]);

      const e1 = await provider.embed('jwt token authentication');
      const e2 = await provider.embed('authentication with jwt tokens');
      const e3 = await provider.embed('database sql queries');

      const sim12 = cosineSimilarity(e1, e2);
      const sim13 = cosineSimilarity(e1, e3);

      expect(sim12).toBeGreaterThan(sim13);
    });

    it('should handle batch embedding', async () => {
      const provider = new TfIdfEmbeddingProvider(64);
      const texts = ['first document', 'second document', 'third document'];

      const embeddings = await provider.embedBatch(texts);

      expect(embeddings.length).toBe(3);
      expect(embeddings[0].length).toBe(64);
    });

    it('should build vocabulary from documents', async () => {
      const provider = new TfIdfEmbeddingProvider(128);

      provider.buildVocabulary([
        'the quick brown fox',
        'the lazy dog',
        'quick dog runs',
      ]);

      const e1 = await provider.embed('quick fox');
      const e2 = await provider.embed('lazy dog');

      const norm1 = Math.sqrt(e1.reduce((sum, v) => sum + v * v, 0));
      const norm2 = Math.sqrt(e2.reduce((sum, v) => sum + v * v, 0));

      expect(norm1).toBeCloseTo(1, 5);
      expect(norm2).toBeCloseTo(1, 5);
    });
  });

  describe('SemanticScorer', () => {
    it('should compute similarity between task and K-node', async () => {
      const scorer = createDefaultScorer(128);

      const knode = createMockKNode(
        'auth-knode',
        'Always validate JWT tokens before processing requests',
        'Improve auth'
      );

      const context: ActivationContext = {
        taskDescription: 'Fix JWT token validation bug',
        taskKeywords: ['jwt', 'token', 'validation', 'bug'],
      };

      const similarity = await scorer.calculateSimilarity(context, knode);

      expect(similarity).toBeGreaterThanOrEqual(0);
      expect(similarity).toBeLessThanOrEqual(1);
    });

    it('should cache K-node embeddings', async () => {
      const scorer = createDefaultScorer(64);

      const knode = createMockKNode('test-knode', 'Test content');

      await scorer.getKNodeEmbedding(knode);

      const cache = scorer.getCache();
      expect(cache.embeddings['test-knode']).toBeDefined();
      expect(cache.embeddings['test-knode'].length).toBe(64);
    });

    it('should score multiple K-nodes', async () => {
      const scorer = createDefaultScorer(128);

      const knodes = [
        createMockKNode('knode-1', 'JWT authentication tokens', 'Auth'),
        createMockKNode('knode-2', 'Database connection pooling', 'DB'),
        createMockKNode('knode-3', 'API rate limiting patterns', 'API'),
      ];

      const context: ActivationContext = {
        taskDescription: 'Implement JWT authentication',
        taskKeywords: ['jwt', 'authentication', 'implement'],
      };

      const scores = await scorer.scoreKNodes(context, knodes);

      expect(scores.size).toBe(3);
      expect(scores.has('knode-1')).toBe(true);
      expect(scores.has('knode-2')).toBe(true);
      expect(scores.has('knode-3')).toBe(true);
    });

    it('should build from K-nodes for TF-IDF', async () => {
      const scorer = createDefaultScorer(128);

      const knodes = [
        createMockKNode('k1', 'Authentication with JWT tokens'),
        createMockKNode('k2', 'Database queries and optimization'),
        createMockKNode('k3', 'API design patterns'),
      ];

      await scorer.buildFromKNodes(knodes);

      const context: ActivationContext = {
        taskDescription: 'JWT token handling',
        taskKeywords: ['jwt', 'token'],
      };

      const scores = await scorer.scoreKNodes(context, knodes);
      expect(scores.size).toBe(3);
    });

    it('should clear cache', async () => {
      const scorer = createDefaultScorer(64);

      const knode = createMockKNode('test', 'Content');
      await scorer.getKNodeEmbedding(knode);

      expect(scorer.getCache().embeddings['test']).toBeDefined();

      scorer.clearCache();

      expect(scorer.getCache().embeddings['test']).toBeUndefined();
    });

    it('should load cache from saved state', async () => {
      const scorer = createDefaultScorer(64);

      const cache = {
        embeddings: {
          test: new Array(64).fill(0),
        },
        lastUpdated: new Date().toISOString(),
        provider: 'TfIdfEmbeddingProvider',
        dimensions: 64,
      };

      scorer.loadCache(cache);
      expect(scorer.getCache().embeddings['test']).toBeDefined();
    });
  });
});
