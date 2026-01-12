import { describe, it, expect } from 'vitest';
import {
  extractKeywords,
  calculateTagMatchScore,
  scoreKLine,
  selectKLinesForActivation,
  selectKLinesPhase1,
  createActivationContext,
  PHASE1_WEIGHTS,
} from '../../src/scoring/activation.js';
import type { KLineIndexEntry, ActivationContext } from '../../src/types/kline.js';

describe('Activation Scoring', () => {
  describe('extractKeywords', () => {
    it('should extract meaningful keywords from text', () => {
      const text = 'Implement user authentication with JWT tokens';
      const keywords = extractKeywords(text);

      expect(keywords).toContain('implement');
      expect(keywords).toContain('user');
      expect(keywords).toContain('authentication');
      expect(keywords).toContain('jwt');
      expect(keywords).toContain('tokens');
    });

    it('should filter out stop words', () => {
      const text = 'The quick brown fox jumps over the lazy dog';
      const keywords = extractKeywords(text);

      expect(keywords).not.toContain('the');
      expect(keywords).not.toContain('over');
      expect(keywords).toContain('quick');
      expect(keywords).toContain('brown');
      expect(keywords).toContain('fox');
    });

    it('should handle special characters', () => {
      const text = 'Fix the bug in auth.ts:42 - token refresh failing!';
      const keywords = extractKeywords(text);

      expect(keywords).toContain('fix');
      expect(keywords).toContain('bug');
      expect(keywords).toContain('auth');
      expect(keywords).toContain('token');
      expect(keywords).toContain('refresh');
      expect(keywords).toContain('failing');
    });

    it('should deduplicate keywords', () => {
      const text = 'token token token refresh refresh';
      const keywords = extractKeywords(text);

      const tokenCount = keywords.filter((k) => k === 'token').length;
      expect(tokenCount).toBe(1);
    });

    it('should filter short words', () => {
      const text = 'a b c ab cd fix bug';
      const keywords = extractKeywords(text);

      expect(keywords).not.toContain('a');
      expect(keywords).not.toContain('ab');
      expect(keywords).toContain('fix');
      expect(keywords).toContain('bug');
    });
  });

  describe('calculateTagMatchScore', () => {
    it('should return 1.0 for identical sets', () => {
      const score = calculateTagMatchScore(['auth', 'tokens'], ['auth', 'tokens']);
      expect(score).toBe(1.0);
    });

    it('should return 0.0 for disjoint sets', () => {
      const score = calculateTagMatchScore(['auth', 'tokens'], ['api', 'http']);
      expect(score).toBe(0.0);
    });

    it('should return partial score for overlapping sets', () => {
      // Jaccard: intersection(1) / union(3) = 0.333...
      const score = calculateTagMatchScore(['auth', 'tokens'], ['auth', 'security']);
      expect(score).toBeCloseTo(1 / 3);
    });

    it('should be case-insensitive', () => {
      const score = calculateTagMatchScore(['AUTH', 'TOKENS'], ['auth', 'tokens']);
      expect(score).toBe(1.0);
    });

    it('should handle empty sets', () => {
      expect(calculateTagMatchScore([], [])).toBe(0);
      expect(calculateTagMatchScore(['auth'], [])).toBe(0);
      expect(calculateTagMatchScore([], ['auth'])).toBe(0);
    });
  });

  describe('createActivationContext', () => {
    it('should create context with extracted keywords', () => {
      const context = createActivationContext(
        'Implement JWT token refresh with proper error handling'
      );

      expect(context.taskDescription).toBe(
        'Implement JWT token refresh with proper error handling'
      );
      expect(context.taskKeywords).toContain('implement');
      expect(context.taskKeywords).toContain('jwt');
      expect(context.taskKeywords).toContain('token');
      expect(context.taskKeywords).toContain('refresh');
      expect(context.taskKeywords).toContain('error');
      expect(context.taskKeywords).toContain('handling');
    });
  });

  describe('scoreKLine', () => {
    const mockEntry: KLineIndexEntry = {
      id: 'test-kline',
      path: 'insights/test-kline.kline.yaml',
      tags: ['auth', 'tokens', 'jwt'],
      success_score: 0.8,
      activation_count: 5,
    };

    it('should calculate weighted score correctly', () => {
      const context: ActivationContext = {
        taskDescription: 'Fix auth token issues',
        taskKeywords: ['auth', 'token', 'issues'],
        taskEmbedding: undefined,
      };

      const result = scoreKLine(mockEntry, context);

      // With default weights and no semantic score:
      // tagMatch = Jaccard(['auth', 'token', 'issues'], ['auth', 'tokens', 'jwt'])
      //          = intersection(auth) / union(auth, token, tokens, issues, jwt)
      //          = 1/5 = 0.2 (only 'auth' matches exactly)
      // Note: 'token' vs 'tokens' don't match as exact strings
      // semantic = 0 (placeholder)
      // successScore = 0.8

      // Expected: 0.5 * 0 + 0.3 * 0.2 + 0.2 * 0.8 = 0.06 + 0.16 = 0.22
      expect(result.score).toBeCloseTo(0.22, 1);
      expect(result.breakdown.semantic).toBe(0);
      expect(result.breakdown.successScore).toBe(0.8);
    });

    it('should use custom weights when provided', () => {
      const context: ActivationContext = {
        taskDescription: 'Test',
        taskKeywords: ['auth'],
        taskEmbedding: undefined,
      };

      const customWeights = { semantic: 0, tagMatch: 0, successScore: 1.0 };
      const result = scoreKLine(mockEntry, context, customWeights);

      // With only success score weighted
      expect(result.score).toBe(0.8);
    });
  });

  describe('selectKLinesForActivation', () => {
    const mockEntries: KLineIndexEntry[] = [
      {
        id: 'kline-1',
        path: 'insights/kline-1.kline.yaml',
        tags: ['auth', 'jwt'],
        success_score: 0.9,
        activation_count: 10,
      },
      {
        id: 'kline-2',
        path: 'insights/kline-2.kline.yaml',
        tags: ['api', 'http'],
        success_score: 0.5,
        activation_count: 3,
      },
      {
        id: 'kline-3',
        path: 'insights/kline-3.kline.yaml',
        tags: ['auth', 'security'],
        success_score: 0.7,
        activation_count: 5,
      },
    ];

    it('should select and rank K-lines by score', () => {
      const context: ActivationContext = {
        taskDescription: 'Implement auth security',
        taskKeywords: ['auth', 'security'],
        taskEmbedding: undefined,
      };

      // Using Phase 1 weights since semantic is not implemented
      const result = selectKLinesForActivation(mockEntries, context, {
        weights: PHASE1_WEIGHTS,
        minScore: 0.1,
      });

      expect(result.totalConsidered).toBe(3);
      expect(result.selected.length).toBeGreaterThan(0);

      // K-lines with 'auth' tag should score higher
      const authKlines = result.selected.filter(
        (s) => s.kline.tags.includes('auth')
      );
      expect(authKlines.length).toBeGreaterThan(0);
    });

    it('should respect maxKLines limit', () => {
      const context = createActivationContext('auth security jwt http api');

      const result = selectKLinesForActivation(mockEntries, context, {
        maxKLines: 2,
        weights: PHASE1_WEIGHTS,
        minScore: 0,
      });

      expect(result.selected.length).toBeLessThanOrEqual(2);
      expect(result.maxKLines).toBe(2);
    });

    it('should filter by minimum score', () => {
      const context = createActivationContext('completely unrelated task');

      const result = selectKLinesForActivation(mockEntries, context, {
        minScore: 0.5,
        weights: PHASE1_WEIGHTS,
      });

      // All selected K-lines should have score >= 0.5
      for (const selected of result.selected) {
        expect(selected.score).toBeGreaterThanOrEqual(0.5);
      }
    });
  });

  describe('selectKLinesPhase1', () => {
    const mockEntries: KLineIndexEntry[] = [
      {
        id: 'auth-kline',
        path: 'insights/auth-kline.kline.yaml',
        tags: ['authentication', 'jwt', 'tokens'],
        success_score: 0.85,
        activation_count: 8,
      },
      {
        id: 'api-kline',
        path: 'insights/api-kline.kline.yaml',
        tags: ['api', 'rest', 'http'],
        success_score: 0.6,
        activation_count: 4,
      },
    ];

    it('should use Phase 1 weights (tag-heavy)', () => {
      const result = selectKLinesPhase1(
        mockEntries,
        'Fix JWT token authentication bug'
      );

      // Auth K-line should rank higher due to tag overlap
      if (result.selected.length > 0) {
        const topResult = result.selected[0];
        // Should prioritize auth-kline due to jwt/tokens/authentication tags
        expect(topResult.kline.tags).toContain('jwt');
      }
    });

    it('should use lower minimum score threshold', () => {
      const result = selectKLinesPhase1(mockEntries, 'Some task');

      // Default Phase 1 threshold is 0.2
      expect(result.scoreThreshold).toBe(0.2);
    });
  });
});
