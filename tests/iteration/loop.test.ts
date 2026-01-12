import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  detectConvergence,
  estimateIterationCost,
  createRunState,
  IterationLoop,
  type AgentExecutor,
  type GitOps,
} from '../../src/iteration/loop.js';
import type { IterationRecord, ProgressEvaluation } from '../../src/coordinator/types.js';
import type { RecursivelyConfig } from '../../src/skill/config.js';

// Mock iteration records for testing
function createMockIteration(
  number: number,
  linesAdded: number,
  linesRemoved: number,
  isComplete = false
): IterationRecord {
  return {
    number,
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    changes: {
      filesModified: ['file.ts'],
      linesAdded,
      linesRemoved,
      summary: 'Test iteration',
    },
    evaluation: {
      progress_percent: number * 20,
      is_complete: isComplete,
      should_continue: !isComplete,
      rationale: 'Test',
      next_focus: 'Continue',
      simplification_opportunities: [],
    },
    klinesCreated: [],
    klinesActivated: [],
    subGoalsWorked: [],
    estimatedCost: 0.5,
  };
}

describe('Iteration Loop Utilities', () => {
  describe('detectConvergence', () => {
    it('should return false when not enough iterations', () => {
      const iterations = [createMockIteration(1, 5, 2)];

      expect(detectConvergence(iterations, 10, 3)).toBe(false);
    });

    it('should return true when all recent iterations below threshold', () => {
      const iterations = [
        createMockIteration(1, 50, 20),
        createMockIteration(2, 30, 10),
        createMockIteration(3, 3, 2), // 5 total
        createMockIteration(4, 2, 1), // 3 total
        createMockIteration(5, 1, 0), // 1 total
      ];

      expect(detectConvergence(iterations, 10, 3)).toBe(true);
    });

    it('should return false when recent iterations exceed threshold', () => {
      const iterations = [
        createMockIteration(1, 50, 20),
        createMockIteration(2, 30, 10),
        createMockIteration(3, 3, 2),
        createMockIteration(4, 15, 5), // 20 total - exceeds
        createMockIteration(5, 1, 0),
      ];

      expect(detectConvergence(iterations, 10, 3)).toBe(false);
    });

    it('should only consider lookback window', () => {
      const iterations = [
        createMockIteration(1, 100, 50), // Not in lookback
        createMockIteration(2, 3, 2),
        createMockIteration(3, 2, 1),
        createMockIteration(4, 1, 0),
      ];

      // Lookback of 3 means only iterations 2, 3, 4
      expect(detectConvergence(iterations, 10, 3)).toBe(true);
    });
  });

  describe('estimateIterationCost', () => {
    it('should calculate base cost plus per-subgoal cost', () => {
      const cost = estimateIterationCost(3, 1);

      // $0.50 base + $0.30 * 3 = $1.40
      expect(cost).toBeCloseTo(1.4);
    });

    it('should handle zero subgoals', () => {
      const cost = estimateIterationCost(0, 1);

      expect(cost).toBeCloseTo(0.5);
    });
  });

  describe('createRunState', () => {
    it('should create initial run state', () => {
      const state = createRunState('Test task');

      expect(state.task).toBe('Test task');
      expect(state.runId).toMatch(/^run-\d+-[a-z0-9]+$/);
      expect(state.currentIteration).toBe(0);
      expect(state.iterations).toEqual([]);
      expect(state.status).toBe('running');
      expect(state.totalCost).toBe(0);
      expect(state.decomposition).toBeNull();
    });
  });
});

describe('IterationLoop', () => {
  let tempDir: string;
  let config: RecursivelyConfig;
  let mockExecutor: AgentExecutor;
  let mockGitOps: GitOps;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'iteration-test-'));

    config = {
      maxIterations: 5,
      maxCost: 50,
      convergenceThreshold: 10,
      convergenceLookback: 3,
      autoPromote: false,
      verbose: false,
      dryRun: false,
      projectRoot: tempDir,
      task: 'Test task',
    };

    mockExecutor = {
      execute: async () => 'Mock output',
    };

    mockGitOps = {
      getDiff: async () => ({ filesModified: [], linesAdded: 0, linesRemoved: 0 }),
      getHead: async () => 'abc123',
      hasChanges: async () => false,
    };
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('should initialize K-line store', async () => {
    const loop = new IterationLoop(config, mockExecutor, mockGitOps);
    await loop.initialize();

    // Check that .klines directory was created
    const stat = await fs.stat(path.join(tempDir, '.klines'));
    expect(stat.isDirectory()).toBe(true);
  });

  it('should track iteration state', async () => {
    const loop = new IterationLoop(config, mockExecutor, mockGitOps);
    await loop.initialize();

    expect(loop.getState().currentIteration).toBe(0);

    const iter1 = loop.startIteration();
    expect(iter1).toBe(1);
    expect(loop.getState().currentIteration).toBe(1);

    const iter2 = loop.startIteration();
    expect(iter2).toBe(2);
  });

  it('should record iterations', async () => {
    const loop = new IterationLoop(config, mockExecutor, mockGitOps);
    await loop.initialize();

    loop.startIteration();

    const changes = {
      filesModified: ['test.ts'],
      linesAdded: 10,
      linesRemoved: 5,
      summary: 'Added feature',
    };

    const evaluation: ProgressEvaluation = {
      progress_percent: 50,
      is_complete: false,
      should_continue: true,
      rationale: 'Halfway there',
      next_focus: 'Continue',
      simplification_opportunities: [],
    };

    loop.recordIteration(changes, evaluation, ['kline-1'], ['kline-2'], ['goal-1']);

    const state = loop.getState();
    expect(state.iterations).toHaveLength(1);
    expect(state.iterations[0].changes.linesAdded).toBe(10);
    expect(state.iterations[0].klinesCreated).toEqual(['kline-1']);
    expect(state.totalCost).toBeGreaterThan(0);
  });

  describe('shouldStop', () => {
    it('should stop at max iterations', async () => {
      config.maxIterations = 2;
      const loop = new IterationLoop(config, mockExecutor, mockGitOps);
      await loop.initialize();

      loop.startIteration();
      loop.startIteration();

      const result = loop.shouldStop();
      expect(result.stop).toBe(true);
      expect(result.reason).toContain('Maximum iterations');
    });

    it('should stop when task is complete', async () => {
      const loop = new IterationLoop(config, mockExecutor, mockGitOps);
      await loop.initialize();

      loop.startIteration();
      loop.recordIteration(
        { filesModified: [], linesAdded: 0, linesRemoved: 0, summary: '' },
        {
          progress_percent: 100,
          is_complete: true,
          should_continue: false,
          rationale: 'Done',
          next_focus: '',
          simplification_opportunities: [],
        },
        [],
        [],
        []
      );

      const result = loop.shouldStop();
      expect(result.stop).toBe(true);
      expect(result.reason).toContain('complete');
    });

    it('should stop when coordinator says to stop', async () => {
      const loop = new IterationLoop(config, mockExecutor, mockGitOps);
      await loop.initialize();

      loop.startIteration();
      loop.recordIteration(
        { filesModified: [], linesAdded: 0, linesRemoved: 0, summary: '' },
        {
          progress_percent: 50,
          is_complete: false,
          should_continue: false,
          rationale: 'Blocked on external dependency',
          next_focus: '',
          simplification_opportunities: [],
        },
        [],
        [],
        []
      );

      const result = loop.shouldStop();
      expect(result.stop).toBe(true);
      expect(result.reason).toContain('Blocked');
    });
  });

  it('should calculate iteration quality', async () => {
    const loop = new IterationLoop(config, mockExecutor, mockGitOps);
    await loop.initialize();

    // Code reduction case
    const quality1 = loop.calculateIterationQuality(
      { filesModified: ['a.ts'], linesAdded: 10, linesRemoved: 30, summary: '' },
      { progress_percent: 80, is_complete: false, should_continue: true, rationale: '', next_focus: '', simplification_opportunities: [] }
    );

    // Should get bonus for code reduction
    expect(quality1).toBeGreaterThan(0.5);

    // Completion case
    const quality2 = loop.calculateIterationQuality(
      { filesModified: ['a.ts'], linesAdded: 10, linesRemoved: 5, summary: '' },
      { progress_percent: 100, is_complete: true, should_continue: false, rationale: '', next_focus: '', simplification_opportunities: [] }
    );

    // Should get completion bonus
    expect(quality2).toBeGreaterThan(0.7);
  });

  it('should generate summary', async () => {
    const loop = new IterationLoop(config, mockExecutor, mockGitOps);
    await loop.initialize();

    loop.startIteration();
    loop.recordIteration(
      { filesModified: ['a.ts'], linesAdded: 50, linesRemoved: 20, summary: 'First iteration' },
      { progress_percent: 50, is_complete: false, should_continue: true, rationale: '', next_focus: '', simplification_opportunities: [] },
      ['kline-1'],
      ['kline-2'],
      ['goal-1']
    );

    loop.complete('Task done');

    const summary = loop.generateSummary();

    expect(summary).toContain('Test task');
    expect(summary).toContain('completed');
    expect(summary).toContain('+50/-20');
    expect(summary).toContain('Created: 1');
  });
});
