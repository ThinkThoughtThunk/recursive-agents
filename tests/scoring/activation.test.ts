import { describe, it, expect } from 'vitest';
import {
  extractKeywords,
  calculateAgentMatchScore,
  getAgentSuccessScore,
  scoreKNode,
  selectKNodesForActivation,
  selectKNodesBasic,
  createActivationContext,
  V2_NO_SEMANTIC_WEIGHTS,
} from '../../src/scoring/activation.js';
import type { KNodeIndexEntry, ActivationContext } from '../../src/types/kline.js';

function createEntry(
  id: string,
  attachedAgents: string[],
  successScore: number
): KNodeIndexEntry {
  return {
    id,
    path: `nodes/${id}.knode.yaml`,
    level: 3,
    attached_agents: attachedAgents,
    level_band: { min: 1, max: 4 },
    agent_success: attachedAgents.reduce((acc, agent) => {
      acc[agent] = successScore;
      return acc;
    }, {} as Record<string, number>),
    activation_count: 5,
  };
}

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
  });

  describe('calculateAgentMatchScore', () => {
    it('should return 1.0 for direct agent match', () => {
      const score = calculateAgentMatchScore('implementer', ['implementer']);
      expect(score).toBe(1.0);
    });

    it('should return 0.5 for adjacent level match', () => {
      const score = calculateAgentMatchScore('implementer', ['debugger']);
      expect(score).toBe(0.5);
    });

    it('should return 0.0 when no match', () => {
      const score = calculateAgentMatchScore('formatter', ['coordinator']);
      expect(score).toBe(0.0);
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

    it('should infer current level from agent', () => {
      const context = createActivationContext('Test task', 'debugger');
      expect(context.currentLevel).toBe(2);
    });
  });

  describe('getAgentSuccessScore', () => {
    it('should return direct agent success score', () => {
      const entry = createEntry('knode-1', ['implementer'], 0.8);
      const score = getAgentSuccessScore(entry, 'implementer');
      expect(score).toBe(0.8);
    });

    it('should return similar level agent score', () => {
      const entry = createEntry('knode-2', ['implementer'], 0.7);
      const score = getAgentSuccessScore(entry, 'refactorer');
      expect(score).toBe(0.7);
    });
  });

  describe('scoreKNode', () => {
    const mockEntry: KNodeIndexEntry = {
      id: 'test-knode',
      path: 'nodes/test-knode.knode.yaml',
      level: 3,
      attached_agents: ['implementer'],
      level_band: { min: 1, max: 4 },
      agent_success: { implementer: 0.8 },
      activation_count: 5,
    };

    it('should calculate weighted score correctly', () => {
      const context: ActivationContext = {
        taskDescription: 'Fix auth token issues',
        taskKeywords: ['auth', 'token', 'issues'],
        currentAgent: 'implementer',
      };

      const result = scoreKNode(mockEntry, context, {
        semantic: 0,
        agentMatch: 0.5,
        successScore: 0.5,
      });

      expect(result.score).toBeCloseTo(0.9, 5);
      expect(result.breakdown.semantic).toBe(0);
      expect(result.breakdown.successScore).toBe(0.8);
    });
  });

  describe('selectKNodesForActivation', () => {
    const mockEntries: KNodeIndexEntry[] = [
      createEntry('knode-1', ['implementer'], 0.9),
      createEntry('knode-2', ['implementer'], 0.5),
      createEntry('knode-3', ['debugger'], 0.7),
    ];

    it('should select and rank K-nodes by score', () => {
      const context: ActivationContext = {
        taskDescription: 'Implement auth security',
        taskKeywords: ['auth', 'security'],
        currentAgent: 'implementer',
      };

      const result = selectKNodesForActivation(mockEntries, context, {
        weights: V2_NO_SEMANTIC_WEIGHTS,
        minScore: 0.1,
      });

      expect(result.totalConsidered).toBe(3);
      expect(result.selected.length).toBeGreaterThan(0);
      expect(result.selected[0].knode.id).toBe('knode-1');
    });

    it('should respect maxKNodes limit', () => {
      const context = createActivationContext('auth security jwt http api', 'implementer');

      const result = selectKNodesForActivation(mockEntries, context, {
        maxKNodes: 2,
        weights: V2_NO_SEMANTIC_WEIGHTS,
        minScore: 0,
      });

      expect(result.selected.length).toBeLessThanOrEqual(2);
      expect(result.maxKNodes).toBe(2);
    });
  });

  describe('selectKNodesBasic', () => {
    it('should filter by minimum score', () => {
      const entries = [
        createEntry('knode-1', ['implementer'], 0.9),
        createEntry('knode-2', ['implementer'], 0.1),
      ];

      const result = selectKNodesBasic(entries, 'auth task', 'implementer', {
        minScore: 0.9,
      });

      expect(result.selected.length).toBe(1);
      expect(result.selected[0].knode.id).toBe('knode-1');
    });
  });
});
