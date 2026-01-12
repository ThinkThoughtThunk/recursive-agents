/**
 * Skill Entry Point
 *
 * This is the entry point for the /recursively skill when invoked
 * from Claude Code. It parses arguments and runs the recursive loop.
 *
 * Usage from Claude Code:
 * ```
 * /recursively "Implement user authentication"
 * ```
 */

import { parseArgs } from './config.js';
import { RecursiveRunner, type OutputHandler } from './runner.js';
import { createGitOps } from '../integrations/git.js';
import { createExecutor, type TaskToolInvoker } from '../integrations/claude-executor.js';

/**
 * Skill context provided by Claude Code
 */
export interface SkillContext {
  /** Current working directory */
  cwd: string;

  /** Raw arguments string from user */
  args: string;

  /** Task tool invoker for spawning sub-agents */
  taskInvoker?: TaskToolInvoker;

  /** Output handler for logging */
  output?: OutputHandler;
}

/**
 * Default output handler that uses console
 */
const defaultOutput: OutputHandler = {
  log: (msg) => console.log(msg),
  verbose: (msg) => console.log(`[verbose] ${msg}`),
  error: (msg) => console.error(`[error] ${msg}`),
  progress: (iter, total, msg) => console.log(`[${iter}/${total}] ${msg}`),
};

/**
 * Main entry point for the /recursively skill
 */
export async function runRecursively(context: SkillContext): Promise<{
  success: boolean;
  summary: string;
  iterations: number;
  klinesCreated: number;
}> {
  const output = context.output || defaultOutput;

  try {
    // Parse arguments
    const config = parseArgs(context.args, context.cwd);

    // Create dependencies
    const executor = createExecutor(context.taskInvoker);
    const gitOps = createGitOps(context.cwd);

    // Create and run
    const runner = new RecursiveRunner(config, executor, gitOps, output);
    const result = await runner.run();

    return {
      success: result.success,
      summary: result.summary,
      iterations: result.iterations,
      klinesCreated: result.klinesCreated,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    output.error(message);

    return {
      success: false,
      summary: `Failed: ${message}`,
      iterations: 0,
      klinesCreated: 0,
    };
  }
}

/**
 * Skill instructions to be injected into the agent's context
 *
 * These instructions guide the agent on how to use the skill effectively.
 */
export const SKILL_INSTRUCTIONS = `
## /recursively Skill

You have access to the /recursively skill for running tasks with accumulated memory.

### When to Use

Use /recursively when:
- The task is complex and might benefit from multiple passes
- You want insights from previous similar work to be automatically applied
- The task involves significant code changes that could be iteratively refined

### How to Invoke

\`\`\`
/recursively "Your task description here"
\`\`\`

### Available Flags

- \`--max-iterations N\` - Limit iterations (default: 20)
- \`--verbose\` - Show detailed K-line activation logs
- \`--dry-run\` - Just show the task decomposition without executing

### K-line System

The skill uses K-lines (Knowledge lines) to remember insights across runs:

1. When you solve a problem or discover something valuable, create a K-line:

\`\`\`
<kline>
tags: [relevant, tags, here]
insight: |
  Your insight about what you learned
</kline>
\`\`\`

2. K-lines are automatically activated for future relevant tasks
3. High-value K-lines get promoted for broader visibility

### Best Practices

- Be specific in your task description
- Create K-lines when you discover non-obvious solutions
- Focus on simplification - the system rewards code reduction
`;

/**
 * Export for direct CLI usage
 */
export async function cli(args: string[]): Promise<void> {
  const cwd = process.cwd();
  const argsString = args.join(' ');

  if (!argsString || argsString === '--help' || argsString === '-h') {
    console.log(`
Usage: recursively "task description" [--flags]

Flags:
  --max-iterations <n>       Maximum iterations (default: 20)
  --max-cost <n>            Maximum cost in USD (default: 50)
  --convergence-threshold <n> Lines changed for convergence (default: 10)
  --auto-promote            Auto-append to AGENTS.md
  --verbose                 Show detailed logs
  --dry-run                 Plan only, don't execute

Examples:
  recursively "Implement user authentication"
  recursively "Fix the login bug" --max-iterations 10 --verbose
`);
    return;
  }

  const result = await runRecursively({
    cwd,
    args: argsString,
  });

  process.exit(result.success ? 0 : 1);
}
