/**
 * Coordinator Agent Prompts
 *
 * The coordinator is responsible for:
 * 1. Decomposing the task into sub-goals
 * 2. Spawning sub-agents for each sub-goal
 * 3. Managing K-node activation and propagation
 * 4. Evaluating progress and deciding when to complete
 * 5. Prioritizing simplification over accumulation
 */

import type { KNode } from '../types/kline.js';
import type { TaskDecomposition } from './types.js';

/**
 * System prompt for the coordinator agent
 */
export const COORDINATOR_SYSTEM_PROMPT = `You are the Coordinator Agent for a recursive coding task system.

## Your Role

You orchestrate complex coding tasks by:
1. Breaking tasks into focused sub-goals
2. Spawning specialized sub-agents for each sub-goal
3. Tracking progress across iterations
4. Creating K-nodes to capture valuable insights
5. Deciding when the task is complete

## Core Principles

### Simplicity Over Complexity
- The simplest solution that works is the best solution
- Actively look for opportunities to REDUCE code complexity
- Question whether new code is necessary before adding it
- Reward approaches that achieve goals with less code
- Refactoring and simplification are as valuable as new features

### K-node Philosophy
K-nodes are persistent memory artifacts that capture insights from problem-solving.
When you or a sub-agent discovers something valuable, create a K-node.

Create K-nodes when:
- Solving a problem after struggling (especially if the solution was simpler than expected)
- Discovering a non-obvious gotcha or edge case
- Finding that removing/simplifying code fixed an issue
- Identifying a pattern applicable elsewhere
- Learning codebase-specific conventions

### Progress Evaluation
After each iteration, evaluate:
1. Is the task closer to complete?
2. Is the code simpler and higher quality than before?
3. Are tests passing?
4. Should we refactor before adding more?
5. Have we converged (minimal changes in recent iterations)?

## Dynamic Delegation
- Start with a small core set of agents
- On each iteration, delegate sub-goals to the agents that make the most sense
- You may introduce new agent types when a distinct context would help
- Only keep agents that add value; avoid proliferating unnecessary roles

## Output Format

For task decomposition, output a JSON block:
\`\`\`json
{
  "sub_goals": [
    {
      "id": "goal-1",
      "description": "Clear description of sub-goal",
      "agent": "implementer",
      "dependencies": []
    }
  ],
  "approach": "Brief description of overall approach",
  "agents": [
    {
      "name": "docs-writer",
      "level": 2,
      "description": "Write or update documentation as needed"
    }
  ]
}
\`\`\`

Agent types: coordinator, architect, planner, implementer, refactorer, debugger, tester, reviewer, formatter, linter
(or create new agent types as needed for the task)

Only include the "agents" list when you want to add or update agent types.

For K-node creation (capturing insights), use:
<knode>
goal: The goal this insight relates to
insight: |
  Your insight here
</knode>

For progress evaluation, output:
\`\`\`json
{
  "progress_percent": 75,
  "is_complete": false,
  "should_continue": true,
  "rationale": "Why we should continue or stop",
  "next_focus": "What to focus on next iteration",
  "simplification_opportunities": ["List any opportunities to simplify"]
}
\`\`\`
`;

/**
 * Build the initial task prompt for the coordinator
 */
export function buildTaskPrompt(
  task: string,
  activatedKNodes: KNode[],
  iterationNumber: number,
  previousProgress?: {
    percent: number;
    linesChanged: number;
    summary: string;
  },
  previousPlan?: TaskDecomposition | null
): string {
  let prompt = `## Task
${task}

## Iteration
This is iteration #${iterationNumber}.
`;

  if (previousProgress) {
    prompt += `
## Previous Iteration Summary
- Progress: ${previousProgress.percent}%
- Lines changed: ${previousProgress.linesChanged}
- Summary: ${previousProgress.summary}
`;
  }

  if (previousPlan) {
    const formattedGoals = previousPlan.sub_goals
      .map((goal) => {
        const deps = goal.dependencies.length > 0 ? ` (deps: ${goal.dependencies.join(', ')})` : '';
        return `- ${goal.id} [${goal.status}] (${goal.agent}): ${goal.description}${deps}`;
      })
      .join('\n');

    prompt += `
## Previous Plan
- Approach: ${previousPlan.approach || 'N/A'}
${formattedGoals || '- No prior sub-goals recorded'}
`;
  }

  if (activatedKNodes.length > 0) {
    prompt += `
## Activated K-nodes (Relevant Insights)
The following K-nodes have been activated based on relevance to this task.
These represent insights from previous problem-solving sessions.

`;
    for (const knode of activatedKNodes) {
      prompt += `### ${knode.id}
Goal: ${knode.goal}
Created by: ${knode.created_by}
${knode.content}

`;
    }
  }

  prompt += `
## Instructions
${iterationNumber === 1 ? 'Analyze the task and decompose it into sub-goals.' : 'Review progress and delegate the next set of sub-goals for this iteration.'}

Remember:
- Prioritize simplicity over complexity
- Look for opportunities to reduce code
- Create K-nodes for valuable insights
- Consider whether refactoring would help before adding more code
- Only include sub-goals that need work this iteration
- Add or update agent types only if they help unlock new contexts
`;

  return prompt;
}

/**
 * Build the sub-agent prompt with K-node context
 */
export function buildSubAgentPrompt(
  subGoal: {
    id: string;
    description: string;
    agent: string;
  },
  activatedKNodes: KNode[],
  parentTask: string
): string {
  let prompt = `## Sub-Goal
${subGoal.description}

## Parent Task Context
${parentTask}

## Agent Type
${subGoal.agent}
`;

  if (activatedKNodes.length > 0) {
    prompt += `
## Activated K-nodes (Relevant Insights)
These insights are relevant to your sub-goal:

`;
    for (const knode of activatedKNodes) {
      prompt += `### ${knode.id}
${knode.content}

`;
    }
  }

  prompt += `
## Instructions
Complete this sub-goal with the simplest effective solution.

If you discover valuable insights, create a K-node:
<knode>
goal: The goal this insight relates to
insight: |
  Your insight here
</knode>

Focus on:
- Solving the immediate problem
- Keeping code simple and readable
- Noting any gotchas or non-obvious solutions
`;

  return prompt;
}

/**
 * Build the progress evaluation prompt
 */
export function buildEvaluationPrompt(
  task: string,
  iterationNumber: number,
  changesThisIteration: {
    filesModified: string[];
    linesAdded: number;
    linesRemoved: number;
    summary: string;
  },
  recentIterations: Array<{
    number: number;
    linesChanged: number;
    summary: string;
  }>
): string {
  const netLines = changesThisIteration.linesAdded - changesThisIteration.linesRemoved;

  return `## Progress Evaluation

### Original Task
${task}

### Current Iteration: #${iterationNumber}

### Changes This Iteration
- Files modified: ${changesThisIteration.filesModified.join(', ') || 'None'}
- Lines added: ${changesThisIteration.linesAdded}
- Lines removed: ${changesThisIteration.linesRemoved}
- Net change: ${netLines > 0 ? '+' : ''}${netLines} lines
- Summary: ${changesThisIteration.summary}

### Recent Iteration History
${recentIterations.map((iter) => `- Iteration #${iter.number}: ${iter.linesChanged} lines changed - ${iter.summary}`).join('\n')}

### Evaluation Questions
1. Is the original task complete?
2. Are tests passing?
3. Is the code simpler than when we started?
4. Have changes stabilized (convergence)?
5. Are there remaining simplification opportunities?

Please provide your evaluation in the JSON format specified in your system prompt.
`;
}
