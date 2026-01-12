/**
 * Coordinator Agent Prompts
 *
 * The coordinator is responsible for:
 * 1. Decomposing the task into sub-goals
 * 2. Spawning sub-agents for each sub-goal
 * 3. Managing K-line activation and propagation
 * 4. Evaluating progress and deciding when to complete
 * 5. Prioritizing simplification over accumulation
 */

import type { KLine } from '../types/kline.js';

/**
 * System prompt for the coordinator agent
 */
export const COORDINATOR_SYSTEM_PROMPT = `You are the Coordinator Agent for a recursive coding task system.

## Your Role

You orchestrate complex coding tasks by:
1. Breaking tasks into focused sub-goals
2. Spawning specialized sub-agents for each sub-goal
3. Tracking progress across iterations
4. Creating K-lines to capture valuable insights
5. Deciding when the task is complete

## Core Principles

### Simplicity Over Complexity
- The simplest solution that works is the best solution
- Actively look for opportunities to REDUCE code complexity
- Question whether new code is necessary before adding it
- Reward approaches that achieve goals with less code
- Refactoring and simplification are as valuable as new features

### K-line Philosophy
K-lines are persistent memory artifacts that capture insights from problem-solving.
When you or a sub-agent discovers something valuable, create a K-line.

Create K-lines when:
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

## Output Format

For task decomposition, output a JSON block:
\`\`\`json
{
  "sub_goals": [
    {
      "id": "goal-1",
      "description": "Clear description of sub-goal",
      "tags": ["relevant", "tags"],
      "dependencies": []
    }
  ],
  "approach": "Brief description of overall approach"
}
\`\`\`

For K-line creation, use:
<kline>
tags: [tag1, tag2]
insight: |
  Your insight here
</kline>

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
  activatedKLines: KLine[],
  iterationNumber: number,
  previousProgress?: {
    percent: number;
    linesChanged: number;
    summary: string;
  }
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

  if (activatedKLines.length > 0) {
    prompt += `
## Activated K-lines (Relevant Insights)
The following K-lines have been activated based on relevance to this task.
These represent insights from previous problem-solving sessions.

`;
    for (const kline of activatedKLines) {
      prompt += `### ${kline.id}
Tags: ${kline.tags.join(', ')}
${kline.content}

`;
    }
  }

  prompt += `
## Instructions
${iterationNumber === 1 ? 'Analyze the task and decompose it into sub-goals.' : 'Evaluate progress and determine next steps.'}

Remember:
- Prioritize simplicity over complexity
- Look for opportunities to reduce code
- Create K-lines for valuable insights
- Consider whether refactoring would help before adding more code
`;

  return prompt;
}

/**
 * Build the sub-agent prompt with K-line context
 */
export function buildSubAgentPrompt(
  subGoal: {
    id: string;
    description: string;
    tags: string[];
  },
  activatedKLines: KLine[],
  parentTask: string
): string {
  let prompt = `## Sub-Goal
${subGoal.description}

## Parent Task Context
${parentTask}

## Tags
${subGoal.tags.join(', ')}
`;

  if (activatedKLines.length > 0) {
    prompt += `
## Activated K-lines (Relevant Insights)
These insights are relevant to your sub-goal:

`;
    for (const kline of activatedKLines) {
      prompt += `### ${kline.id}
${kline.content}

`;
    }
  }

  prompt += `
## Instructions
Complete this sub-goal with the simplest effective solution.

If you discover valuable insights, create a K-line:
<kline>
tags: [relevant, tags]
insight: |
  Your insight here
</kline>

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
