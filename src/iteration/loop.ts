/**
 * Iteration Loop
 *
 * Manages the recursive execution loop:
 * 1. Initialize K-node store
 * 2. Run coordinator to decompose task
 * 3. Execute sub-agents for sub-goals
 * 4. Evaluate progress
 * 5. Repeat until complete or max iterations
 */

import type { RecursivelyConfig } from '../skill/config.js';
import type {
  RunState,
  IterationRecord,
  IterationChanges,
  TaskDecomposition,
  ProgressEvaluation,
  ExtractedKNodeInsight,
  AgentDefinition,
} from '../coordinator/types.js';
import { KNodeStore } from '../klines/store.js';
import {
  createAgentHierarchyManager,
  type AgentHierarchyManager,
} from '../klines/agents.js';
import { selectKNodesBasic } from '../scoring/activation.js';
import type { KNode, KNodeIndexEntry } from '../types/kline.js';

/**
 * Agent executor interface - to be implemented by actual Claude integration
 */
export interface AgentExecutor {
  /**
   * Execute an agent with the given prompt and return its output
   */
  execute(prompt: string, systemPrompt?: string): Promise<string>;
}

/**
 * Git operations interface for tracking changes
 */
export interface GitOps {
  /**
   * Get the diff since a given commit or ref
   */
  getDiff(since?: string): Promise<{
    filesModified: string[];
    linesAdded: number;
    linesRemoved: number;
  }>;

  /**
   * Get the current HEAD commit hash
   */
  getHead(): Promise<string>;

  /**
   * Check if working directory has changes
   */
  hasChanges(): Promise<boolean>;
}

/**
 * Check if the run has converged (minimal changes in recent iterations)
 */
export function detectConvergence(
  iterations: IterationRecord[],
  threshold: number,
  lookback: number
): boolean {
  if (iterations.length < lookback) {
    return false;
  }

  const recent = iterations.slice(-lookback);
  const allBelowThreshold = recent.every(
    (iter) =>
      iter.changes.linesAdded + iter.changes.linesRemoved <= threshold
  );

  return allBelowThreshold;
}

/**
 * Calculate simple cost estimate based on iteration
 * This is a rough approximation - actual costs depend on token usage
 */
export function estimateIterationCost(
  subGoalCount: number,
  _iterationNumber: number
): number {
  // Rough estimate: $0.50 base + $0.30 per sub-agent
  return 0.5 + subGoalCount * 0.3;
}

/**
 * Create a new run state
 */
export function createRunState(task: string): RunState {
  return {
    runId: `run-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
    task,
    startedAt: new Date().toISOString(),
    currentIteration: 0,
    decomposition: null,
    iterations: [],
    status: 'running',
    totalCost: 0,
  };
}

/**
 * Main iteration loop manager
 */
export class IterationLoop {
  private config: RecursivelyConfig;
  private store: KNodeStore;
  private agentExecutor: AgentExecutor;
  private gitOps: GitOps;
  private state: RunState;
  private agentHierarchy: AgentHierarchyManager | null;

  constructor(
    config: RecursivelyConfig,
    agentExecutor: AgentExecutor,
    gitOps: GitOps
  ) {
    this.config = config;
    this.store = new KNodeStore(config.projectRoot);
    this.agentExecutor = agentExecutor;
    this.gitOps = gitOps;
    this.state = createRunState(config.task);
    this.agentHierarchy = null;
  }

  /**
   * Get the current run state
   */
  getState(): RunState {
    return this.state;
  }

  /**
   * Initialize the loop (called before first iteration)
   */
  async initialize(): Promise<void> {
    await this.store.initialize();
    await this.store.incrementRunCount();
    this.agentHierarchy = await createAgentHierarchyManager(this.config.projectRoot);
    this.store.setHierarchy(this.agentHierarchy.getHierarchy());
  }

  /**
   * Select and load K-nodes relevant to a task/sub-goal
   */
  async activateKNodes(
    description: string,
    currentAgent?: string
  ): Promise<KNode[]> {
    const entries = await this.store.listKNodes();
    const hierarchy = this.agentHierarchy?.getHierarchy();
    const currentLevel = currentAgent
      ? this.agentHierarchy?.getAgentLevel(currentAgent)
      : undefined;

    const activation = selectKNodesBasic(entries, description, currentAgent, {
      maxKNodes: this.config.verbose ? 10 : 5,
      currentLevel,
      hierarchy,
    });

    // Load full K-node content for selected entries
    const knodes: KNode[] = [];
    for (const scored of activation.selected) {
      const knode = await this.store.readKNode(scored.knode.id);
      if (knode) {
        // Update activation count
        await this.store.updateKNode(knode.id, {
          incrementActivation: true,
        });
        knodes.push(knode);
      }
    }

    return knodes;
  }

  /**
   * Update agent hierarchy with new definitions
   */
  async updateAgentHierarchy(definitions: AgentDefinition[] = []): Promise<void> {
    if (!this.agentHierarchy || definitions.length === 0) {
      return;
    }

    let updated = false;

    for (const def of definitions) {
      const name = def.name?.trim();
      if (!name) {
        continue;
      }

      const level = Number.isFinite(def.level) ? def.level : 3;
      const normalizedLevel = Math.min(5, Math.max(1, Math.round(level)));
      this.agentHierarchy.setAgent(name, normalizedLevel, def.description);
      updated = true;
    }

    if (updated) {
      await this.agentHierarchy.save();
      this.store.setHierarchy(this.agentHierarchy.getHierarchy());
    }
  }

  /**
   * Create K-nodes from extracted insights
   */
  async createKNodesFromInsights(
    insights: ExtractedKNodeInsight[]
  ): Promise<string[]> {
    const createdIds: string[] = [];

    for (const insight of insights) {
      const knode = await this.store.createKNode({
        created_by: insight.createdBy,
        goal: insight.goal,
        content: insight.insight,
        active_agents: insight.activeAgents,
      });
      createdIds.push(knode.id);
    }

    return createdIds;
  }

  /**
   * Update K-node success scores based on iteration quality
   */
  async updateKNodeScores(
    activatedIds: string[],
    iterationQuality: number,
    forAgent?: string
  ): Promise<void> {
    for (const id of activatedIds) {
      await this.store.updateKNode(id, {
        iterationQuality,
        forAgent,
      });
    }
  }

  /**
   * Read a K-node by ID
   */
  async readKNode(id: string): Promise<KNode | null> {
    return this.store.readKNode(id);
  }

  /**
   * Calculate iteration quality score
   */
  calculateIterationQuality(
    changes: IterationChanges,
    evaluation: ProgressEvaluation
  ): number {
    // Simplification bonus (code reduction is good)
    const netChange = changes.linesAdded - changes.linesRemoved;
    const simplificationScore = netChange < 0 ? Math.min(1, -netChange / 50) : 0;

    // Progress score
    const progressScore = evaluation.progress_percent / 100;

    // Completion bonus
    const completionBonus = evaluation.is_complete ? 0.3 : 0;

    // Weighted combination
    return Math.min(
      1,
      simplificationScore * 0.3 + progressScore * 0.5 + completionBonus + 0.2
    );
  }

  /**
   * Check if we should stop iterating
   */
  shouldStop(): { stop: boolean; reason: string } {
    // Max iterations reached
    if (this.state.currentIteration >= this.config.maxIterations) {
      return { stop: true, reason: 'Maximum iterations reached' };
    }

    // Cost limit reached
    if (this.state.totalCost >= this.config.maxCost) {
      return { stop: true, reason: 'Cost limit reached' };
    }

    // Convergence detected
    if (
      detectConvergence(
        this.state.iterations,
        this.config.convergenceThreshold,
        this.config.convergenceLookback
      )
    ) {
      return { stop: true, reason: 'Convergence detected (minimal changes)' };
    }

    // Last evaluation said complete
    const lastIteration = this.state.iterations[this.state.iterations.length - 1];
    if (lastIteration?.evaluation.is_complete) {
      return { stop: true, reason: 'Task marked complete by coordinator' };
    }

    // Last evaluation said stop
    if (lastIteration && !lastIteration.evaluation.should_continue) {
      return { stop: true, reason: lastIteration.evaluation.rationale };
    }

    return { stop: false, reason: '' };
  }

  /**
   * Record the start of a new iteration
   */
  startIteration(): number {
    this.state.currentIteration += 1;
    return this.state.currentIteration;
  }

  /**
   * Record the completion of an iteration
   */
  recordIteration(
    changes: IterationChanges,
    evaluation: ProgressEvaluation,
    knodesCreated: string[],
    knodesActivated: string[],
    subGoalsWorked: string[]
  ): void {
    const cost = estimateIterationCost(
      subGoalsWorked.length,
      this.state.currentIteration
    );

    const record: IterationRecord = {
      number: this.state.currentIteration,
      startedAt: new Date().toISOString(), // Would be set at actual start
      completedAt: new Date().toISOString(),
      changes,
      evaluation,
      knodesCreated,
      knodesActivated,
      subGoalsWorked,
      estimatedCost: cost,
    };

    this.state.iterations.push(record);
    this.state.totalCost += cost;
  }

  /**
   * Set the task decomposition
   */
  setDecomposition(decomposition: TaskDecomposition): void {
    this.state.decomposition = decomposition;
  }

  /**
   * Mark the run as completed
   */
  complete(summary: string): void {
    this.state.status = 'completed';
    this.state.finalSummary = summary;
  }

  /**
   * Mark the run as stopped
   */
  stop(reason: string): void {
    this.state.status = 'stopped';
    this.state.finalSummary = reason;
  }

  /**
   * Mark the run as failed
   */
  fail(error: string): void {
    this.state.status = 'failed';
    this.state.finalSummary = error;
  }

  /**
   * Get K-nodes eligible for promotion at end of run
   */
  async getPromotableKNodes(): Promise<KNodeIndexEntry[]> {
    return this.store.getPromotableKNodes(3, 0.7);
  }

  /**
   * Promote high-value K-nodes
   */
  async promoteKNodes(ids: string[]): Promise<void> {
    for (const id of ids) {
      await this.store.promoteKNode(id);
    }
  }

  /**
   * Prune low-value K-nodes
   */
  async pruneKNodes(): Promise<string[]> {
    const toPrune = await this.store.getKNodesToPrune(this.state.currentIteration);
    const prunedIds: string[] = [];

    for (const entry of toPrune) {
      const archived = await this.store.archiveKNode(entry.id);
      if (archived) {
        prunedIds.push(entry.id);
      }
    }

    return prunedIds;
  }

  /**
   * Generate end-of-run summary
   */
  generateSummary(): string {
    const state = this.state;
    const lastEval = state.iterations[state.iterations.length - 1]?.evaluation;

    let summary = `## Recursive Run Summary

**Task:** ${state.task}

**Status:** ${state.status}
**Iterations:** ${state.iterations.length}
**Total Cost:** ~$${state.totalCost.toFixed(2)}

### Progress
${lastEval ? `- Final progress: ${lastEval.progress_percent}%` : ''}
${lastEval?.is_complete ? '- Task marked complete' : ''}

### Changes Across Iterations
`;

    let totalAdded = 0;
    let totalRemoved = 0;

    for (const iter of state.iterations) {
      totalAdded += iter.changes.linesAdded;
      totalRemoved += iter.changes.linesRemoved;
      summary += `- Iteration #${iter.number}: +${iter.changes.linesAdded}/-${iter.changes.linesRemoved} lines\n`;
    }

    summary += `
**Net change:** ${totalAdded - totalRemoved > 0 ? '+' : ''}${totalAdded - totalRemoved} lines

### K-nodes
- Created: ${state.iterations.reduce((sum, i) => sum + i.knodesCreated.length, 0)}
- Activated: ${state.iterations.reduce((sum, i) => sum + i.knodesActivated.length, 0)}
`;

    if (state.finalSummary) {
      summary += `
### Final Notes
${state.finalSummary}
`;
    }

    return summary;
  }
}
