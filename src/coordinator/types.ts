/**
 * Types for the coordinator agent
 */

/**
 * A sub-goal identified by the coordinator
 */
export interface SubGoal {
  /** Unique identifier for this sub-goal */
  id: string;

  /** Human-readable description */
  description: string;

  /** Tags for K-line matching */
  tags: string[];

  /** IDs of sub-goals this depends on */
  dependencies: string[];

  /** Current status */
  status: 'pending' | 'in_progress' | 'completed' | 'blocked';
}

/**
 * Task decomposition result from coordinator
 */
export interface TaskDecomposition {
  /** List of sub-goals */
  sub_goals: SubGoal[];

  /** Overall approach description */
  approach: string;
}

/**
 * Progress evaluation from coordinator
 */
export interface ProgressEvaluation {
  /** Estimated completion percentage (0-100) */
  progress_percent: number;

  /** Whether the task is fully complete */
  is_complete: boolean;

  /** Whether to continue iterating */
  should_continue: boolean;

  /** Explanation for the decision */
  rationale: string;

  /** What to focus on in the next iteration */
  next_focus: string;

  /** Identified opportunities for simplification */
  simplification_opportunities: string[];
}

/**
 * Changes made during an iteration
 */
export interface IterationChanges {
  /** Files that were modified */
  filesModified: string[];

  /** Number of lines added */
  linesAdded: number;

  /** Number of lines removed */
  linesRemoved: number;

  /** Human-readable summary */
  summary: string;
}

/**
 * Record of a single iteration
 */
export interface IterationRecord {
  /** Iteration number (1-indexed) */
  number: number;

  /** When this iteration started */
  startedAt: string;

  /** When this iteration completed */
  completedAt: string;

  /** Changes made during this iteration */
  changes: IterationChanges;

  /** Progress evaluation at end of iteration */
  evaluation: ProgressEvaluation;

  /** K-lines created during this iteration */
  klinesCreated: string[];

  /** K-lines activated during this iteration */
  klinesActivated: string[];

  /** Sub-goals worked on */
  subGoalsWorked: string[];

  /** Approximate cost for this iteration (USD) */
  estimatedCost: number;
}

/**
 * State of the entire recursive run
 */
export interface RunState {
  /** Unique identifier for this run */
  runId: string;

  /** The original task */
  task: string;

  /** When the run started */
  startedAt: string;

  /** Current iteration number */
  currentIteration: number;

  /** Task decomposition (set after first iteration) */
  decomposition: TaskDecomposition | null;

  /** All iterations completed so far */
  iterations: IterationRecord[];

  /** Current status */
  status: 'running' | 'completed' | 'stopped' | 'failed';

  /** Total estimated cost so far (USD) */
  totalCost: number;

  /** Final summary (set when completed) */
  finalSummary?: string;
}

/**
 * K-line insight extracted from agent output
 */
export interface ExtractedKLineInsight {
  /** Tags for the K-line */
  tags: string[];

  /** The insight content */
  insight: string;

  /** Which agent created it */
  createdBy: string;
}

/**
 * Parse a task decomposition from coordinator output
 */
export function parseTaskDecomposition(output: string): TaskDecomposition | null {
  const jsonMatch = output.match(/```json\s*([\s\S]*?)\s*```/);
  if (!jsonMatch) return null;

  try {
    const parsed = JSON.parse(jsonMatch[1]);
    if (parsed.sub_goals && Array.isArray(parsed.sub_goals)) {
      return {
        sub_goals: parsed.sub_goals.map((sg: Partial<SubGoal>, index: number) => ({
          id: sg.id || `goal-${index + 1}`,
          description: sg.description || '',
          tags: sg.tags || [],
          dependencies: sg.dependencies || [],
          status: 'pending' as const,
        })),
        approach: parsed.approach || '',
      };
    }
  } catch {
    // JSON parse failed
  }

  return null;
}

/**
 * Parse a progress evaluation from coordinator output
 */
export function parseProgressEvaluation(output: string): ProgressEvaluation | null {
  const jsonMatch = output.match(/```json\s*([\s\S]*?)\s*```/);
  if (!jsonMatch) return null;

  try {
    const parsed = JSON.parse(jsonMatch[1]);
    if ('progress_percent' in parsed) {
      return {
        progress_percent: parsed.progress_percent ?? 0,
        is_complete: parsed.is_complete ?? false,
        should_continue: parsed.should_continue ?? true,
        rationale: parsed.rationale ?? '',
        next_focus: parsed.next_focus ?? '',
        simplification_opportunities: parsed.simplification_opportunities ?? [],
      };
    }
  } catch {
    // JSON parse failed
  }

  return null;
}

/**
 * Extract K-line insights from agent output
 */
export function extractKLineInsights(
  output: string,
  createdBy: string
): ExtractedKLineInsight[] {
  const insights: ExtractedKLineInsight[] = [];
  const klineRegex = /<kline>\s*tags:\s*\[([^\]]*)\]\s*insight:\s*\|?\s*([\s\S]*?)\s*<\/kline>/gi;

  let match;
  while ((match = klineRegex.exec(output)) !== null) {
    const tagsStr = match[1];
    const insight = match[2].trim();

    const tags = tagsStr
      .split(',')
      .map((t) => t.trim().replace(/['"]/g, ''))
      .filter((t) => t.length > 0);

    if (tags.length > 0 && insight.length > 0) {
      insights.push({
        tags,
        insight,
        createdBy,
      });
    }
  }

  return insights;
}
