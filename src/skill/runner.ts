/**
 * Recursive Agent Runner
 *
 * Main orchestrator that ties together:
 * - K-node store and activation
 * - Coordinator agent for task decomposition
 * - Sub-agent spawning for sub-goals
 * - Iteration loop with convergence detection
 * - End-of-run processing (promotion, pruning, summary)
 */

import type { RecursivelyConfig } from './config.js';
import type {
  SubGoal,
  TaskDecomposition,
  ProgressEvaluation,
  ExtractedKNodeInsight,
} from '../coordinator/types.js';
import {
  parseTaskDecomposition,
  parseProgressEvaluation,
  extractKNodeInsights,
} from '../coordinator/types.js';
import {
  COORDINATOR_SYSTEM_PROMPT,
  buildTaskPrompt,
  buildSubAgentPrompt,
  buildEvaluationPrompt,
} from '../coordinator/prompts.js';
import {
  IterationLoop,
  type AgentExecutor,
  type GitOps,
} from '../iteration/loop.js';
import type { KNode } from '../types/kline.js';
import { appendKNodesToDoc } from '../integrations/agents-md.js';

/**
 * Result of running /recursively
 */
export interface RunResult {
  /** Whether the run succeeded */
  success: boolean;

  /** Human-readable summary */
  summary: string;

  /** Number of iterations completed */
  iterations: number;

  /** Approximate total cost */
  totalCost: number;

  /** K-nodes created during run */
  knodesCreated: number;

  /** K-nodes promoted at end */
  knodesPromoted: string[];

  /** K-nodes pruned at end */
  knodesPruned: string[];

  /** Any errors encountered */
  error?: string;
}

/**
 * Output handler for logging progress
 */
export interface OutputHandler {
  log(message: string): void;
  verbose(message: string): void;
  error(message: string): void;
  progress(iteration: number, total: number, message: string): void;
}

/**
 * Default console output handler
 */
export const consoleOutputHandler: OutputHandler = {
  log: (msg) => console.log(msg),
  verbose: (msg) => console.log(`[verbose] ${msg}`),
  error: (msg) => console.error(`[error] ${msg}`),
  progress: (iter, total, msg) =>
    console.log(`[${iter}/${total}] ${msg}`),
};

/**
 * Main runner class
 */
export class RecursiveRunner {
  private config: RecursivelyConfig;
  private agentExecutor: AgentExecutor;
  private gitOps: GitOps;
  private output: OutputHandler;
  private loop: IterationLoop;

  constructor(
    config: RecursivelyConfig,
    agentExecutor: AgentExecutor,
    gitOps: GitOps,
    output: OutputHandler = consoleOutputHandler
  ) {
    this.config = config;
    this.agentExecutor = agentExecutor;
    this.gitOps = gitOps;
    this.output = output;
    this.loop = new IterationLoop(config, agentExecutor, gitOps);
  }

  /**
   * Run the full recursive loop
   */
  async run(): Promise<RunResult> {
    try {
      // Initialize
      this.output.log(`Starting recursive run: "${this.config.task}"`);
      await this.loop.initialize();

      if (this.config.dryRun) {
        return this.dryRun();
      }

      // Get initial git state
      const initialHead = await this.gitOps.getHead();

      // Main loop
      while (true) {
        // Check stop conditions
        const stopCheck = this.loop.shouldStop();
        if (stopCheck.stop) {
          this.output.log(`Stopping: ${stopCheck.reason}`);
          this.loop.stop(stopCheck.reason);
          break;
        }

        // Start new iteration
        const iterNum = this.loop.startIteration();
        this.output.progress(
          iterNum,
          this.config.maxIterations,
          'Starting iteration'
        );

        // Record head before changes
        const headBefore = await this.gitOps.getHead();

        // Run iteration
        const iterationResult = await this.runIteration(iterNum);

        // Get changes
        const diff = await this.gitOps.getDiff(headBefore);
        const changes = {
          filesModified: diff.filesModified,
          linesAdded: diff.linesAdded,
          linesRemoved: diff.linesRemoved,
          summary: iterationResult.summary,
        };

        // Record iteration
        this.loop.recordIteration(
          changes,
          iterationResult.evaluation,
          iterationResult.knodesCreated,
          iterationResult.knodesActivated,
          iterationResult.subGoalsWorked
        );

        // Update K-node scores
        const quality = this.loop.calculateIterationQuality(
          changes,
          iterationResult.evaluation
        );
        await this.loop.updateKNodeScores(
          iterationResult.knodesActivated,
          quality
        );

        this.output.progress(
          iterNum,
          this.config.maxIterations,
          `Completed: ${iterationResult.evaluation.progress_percent}% progress, ${changes.linesAdded + changes.linesRemoved} lines changed`
        );

        // Check if complete
        if (iterationResult.evaluation.is_complete) {
          this.output.log('Task marked complete by coordinator');
          this.loop.complete('Task completed successfully');
          break;
        }
      }

      // End-of-run processing
      return this.finalize();
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.output.error(`Run failed: ${errorMsg}`);
      this.loop.fail(errorMsg);

      return {
        success: false,
        summary: `Run failed: ${errorMsg}`,
        iterations: this.loop.getState().iterations.length,
        totalCost: this.loop.getState().totalCost,
        knodesCreated: 0,
        knodesPromoted: [],
        knodesPruned: [],
        error: errorMsg,
      };
    }
  }

  /**
   * Run a single iteration
   */
  private async runIteration(iterNum: number): Promise<{
    summary: string;
    evaluation: ProgressEvaluation;
    knodesCreated: string[];
    knodesActivated: string[];
    subGoalsWorked: string[];
  }> {
    const allInsights: ExtractedKNodeInsight[] = [];
    const activatedKNodeIds: string[] = [];
    const subGoalsWorked: string[] = [];

    // Activate K-nodes for coordinator
    const coordinatorKNodes = await this.loop.activateKNodes(this.config.task);
    activatedKNodeIds.push(...coordinatorKNodes.map((k) => k.id));

    if (this.config.verbose && coordinatorKNodes.length > 0) {
      this.output.verbose(
        `Activated ${coordinatorKNodes.length} K-nodes for coordinator`
      );
    }

    const decomposition = await this.planIteration(iterNum, coordinatorKNodes);
    this.loop.setDecomposition(decomposition);
    await this.loop.updateAgentHierarchy(decomposition.agents ?? []);

    // Execute sub-goals
    for (const subGoal of decomposition.sub_goals) {
      if (subGoal.status === 'completed') continue;

      // Check dependencies
      const depsComplete = subGoal.dependencies.every((depId) => {
        const dep = decomposition.sub_goals.find((g) => g.id === depId);
        return dep?.status === 'completed';
      });

      if (!depsComplete) {
        if (this.config.verbose) {
          this.output.verbose(
            `Skipping ${subGoal.id}: dependencies not complete`
          );
        }
        continue;
      }

      // Activate K-nodes for this sub-goal
      const subGoalKNodes = await this.loop.activateKNodes(
        subGoal.description,
        subGoal.agent
      );
      activatedKNodeIds.push(...subGoalKNodes.map((k) => k.id));

      // Execute sub-agent
      const result = await this.executeSubGoal(subGoal, subGoalKNodes);
      subGoalsWorked.push(subGoal.id);

      // Extract K-node insights from output
      const insights = extractKNodeInsights(
        result.output,
        `sub-agent:${subGoal.id}`,
        [subGoal.agent]
      );
      allInsights.push(...insights);

      // Mark sub-goal progress (simplified: mark complete after one iteration)
      subGoal.status = 'completed';
    }

    // Create K-nodes from extracted insights
    const createdKNodeIds = await this.loop.createKNodesFromInsights(allInsights);

    if (createdKNodeIds.length > 0) {
      this.output.log(`Created ${createdKNodeIds.length} new K-nodes`);
    }

    // Evaluate progress
    const evaluation = await this.evaluateProgress(iterNum);

    return {
      summary: evaluation.rationale,
      evaluation,
      knodesCreated: createdKNodeIds,
      knodesActivated: [...new Set(activatedKNodeIds)], // dedupe
      subGoalsWorked,
    };
  }

  /**
   * Plan sub-goals for the current iteration
   */
  private async planIteration(
    iterNum: number,
    activatedKNodes: KNode[]
  ): Promise<TaskDecomposition> {
    const state = this.loop.getState();
    const lastIteration = state.iterations[state.iterations.length - 1];
    const previousProgress = lastIteration
      ? {
          percent: lastIteration.evaluation.progress_percent,
          linesChanged:
            lastIteration.changes.linesAdded + lastIteration.changes.linesRemoved,
          summary: lastIteration.changes.summary,
        }
      : undefined;

    const prompt = buildTaskPrompt(
      this.config.task,
      activatedKNodes,
      iterNum,
      previousProgress,
      state.decomposition
    );

    this.output.log(
      iterNum === 1
        ? 'Decomposing task into sub-goals...'
        : 'Delegating sub-goals for this iteration...'
    );

    const output = await this.agentExecutor.execute(
      prompt,
      COORDINATOR_SYSTEM_PROMPT
    );

    const decomposition = parseTaskDecomposition(output);

    if (!decomposition) {
      // Fallback: create a single sub-goal for the whole task
      this.output.verbose(
        'Could not parse decomposition, using single sub-goal'
      );
      return {
        sub_goals: [
          {
            id: 'main-goal',
            description: this.config.task,
            agent: 'implementer',
            dependencies: [],
            status: 'pending',
          },
        ],
        approach: 'Direct implementation',
      };
    }

    this.output.log(
      `Planned ${decomposition.sub_goals.length} sub-goal(s) for iteration ${iterNum}`
    );

    if (this.config.verbose) {
      for (const goal of decomposition.sub_goals) {
        this.output.verbose(`  - ${goal.id}: ${goal.description}`);
      }
    }

    return decomposition;
  }

  /**
   * Execute a sub-goal with a sub-agent
   */
  private async executeSubGoal(
    subGoal: SubGoal,
    activatedKNodes: KNode[]
  ): Promise<{ output: string }> {
    const prompt = buildSubAgentPrompt(
      subGoal,
      activatedKNodes,
      this.config.task
    );

    if (this.config.verbose) {
      this.output.verbose(`Executing sub-goal: ${subGoal.id}`);
    }

    const output = await this.agentExecutor.execute(prompt);

    return { output };
  }

  /**
   * Evaluate progress after iteration
   */
  private async evaluateProgress(
    iterNum: number
  ): Promise<ProgressEvaluation> {
    const state = this.loop.getState();

    // Get recent iteration history
    const recentIterations = state.iterations.slice(-5).map((iter) => ({
      number: iter.number,
      linesChanged: iter.changes.linesAdded + iter.changes.linesRemoved,
      summary: iter.changes.summary,
    }));

    // Get current changes (approximation - would need actual diff)
    const currentChanges = {
      filesModified: [] as string[],
      linesAdded: 0,
      linesRemoved: 0,
      summary: 'Iteration in progress',
    };

    const prompt = buildEvaluationPrompt(
      this.config.task,
      iterNum,
      currentChanges,
      recentIterations
    );

    const output = await this.agentExecutor.execute(
      prompt,
      COORDINATOR_SYSTEM_PROMPT
    );

    const evaluation = parseProgressEvaluation(output);

    if (!evaluation) {
      // Default evaluation if parsing fails
      return {
        progress_percent: Math.min(iterNum * 20, 80),
        is_complete: false,
        should_continue: true,
        rationale: 'Continuing iteration',
        next_focus: 'Continue with remaining sub-goals',
        simplification_opportunities: [],
      };
    }

    return evaluation;
  }

  /**
   * Dry run: just decompose and show plan
   */
  private async dryRun(): Promise<RunResult> {
    this.output.log('DRY RUN: Decomposing task only');

    const coordinatorKNodes = await this.loop.activateKNodes(this.config.task);
    const decomposition = await this.planIteration(1, coordinatorKNodes);

    let summary = `## Dry Run Results\n\n`;
    summary += `**Task:** ${this.config.task}\n\n`;
    summary += `**Approach:** ${decomposition.approach}\n\n`;
    summary += `**Sub-goals:**\n`;

    for (const goal of decomposition.sub_goals) {
      summary += `- **${goal.id}**: ${goal.description}\n`;
      summary += `  Agent: ${goal.agent}\n`;
      if (goal.dependencies.length > 0) {
        summary += `  Dependencies: ${goal.dependencies.join(', ')}\n`;
      }
    }

    summary += `\n**Activated K-nodes:** ${coordinatorKNodes.length}\n`;

    this.output.log(summary);

    return {
      success: true,
      summary,
      iterations: 0,
      totalCost: 0,
      knodesCreated: 0,
      knodesPromoted: [],
      knodesPruned: [],
    };
  }

  /**
   * Finalize the run: promote/prune K-nodes, generate summary
   */
  private async finalize(): Promise<RunResult> {
    const state = this.loop.getState();

    // Get promotable K-nodes
    const promotable = await this.loop.getPromotableKNodes();
    const promotedIds = promotable.map((k) => k.id);

    if (promotedIds.length > 0) {
      this.output.log(
        `Promoting ${promotedIds.length} high-value K-nodes`
      );
      await this.loop.promoteKNodes(promotedIds);
    }

    // Prune low-value K-nodes
    const prunedIds = await this.loop.pruneKNodes();
    if (prunedIds.length > 0) {
      this.output.log(`Pruned ${prunedIds.length} low-value K-nodes`);
    }

    // Generate summary
    const summary = this.loop.generateSummary();

    // Add promoted insights to summary
    if (promotedIds.length > 0) {
      this.output.log('\n### Promoted K-nodes (consider adding to AGENTS.md)');
      for (const id of promotedIds) {
        this.output.log(`- ${id}`);
      }
    }

    // Auto-promote to CLAUDE.md/AGENTS.md if configured
    if (this.config.autoPromote && promotedIds.length > 0) {
      // Load full K-node content for promoted entries
      const promotedKNodes: KNode[] = [];
      for (const id of promotedIds) {
        const knode = await this.loop.readKNode(id);
        if (knode) {
          promotedKNodes.push(knode);
        }
      }

      if (promotedKNodes.length > 0) {
        const result = await appendKNodesToDoc(
          this.config.projectRoot,
          promotedKNodes,
          { createIfMissing: true, deduplicateById: true }
        );

        if (result.success && result.knodesAdded > 0) {
          this.output.log(result.message);
        } else if (!result.success) {
          this.output.error(`Failed to auto-promote: ${result.message}`);
        }
      }
    }

    this.output.log(summary);

    const totalKnodesCreated = state.iterations.reduce(
      (sum, i) => sum + i.knodesCreated.length,
      0
    );

    return {
      success: state.status === 'completed',
      summary,
      iterations: state.iterations.length,
      totalCost: state.totalCost,
      knodesCreated: totalKnodesCreated,
      knodesPromoted: promotedIds,
      knodesPruned: prunedIds,
    };
  }
}
