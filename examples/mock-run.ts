/**
 * Example: Running the recursive agent with mock executors
 *
 * This demonstrates the full flow without requiring Claude Code integration.
 * Run with: npx tsx examples/mock-run.ts
 */

import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import {
  RecursiveRunner,
  type RecursivelyConfig,
  type AgentExecutor,
  type GitOps,
  type OutputHandler,
} from '../src/index.js';

/**
 * Mock agent executor that simulates Claude responses
 */
class MockAgentExecutor implements AgentExecutor {
  private callCount = 0;

  async execute(prompt: string, _systemPrompt?: string): Promise<string> {
    this.callCount++;

    // Simulate task decomposition on first call
    if (prompt.includes('Analyze the task and decompose')) {
      return this.generateDecomposition();
    }

    // Simulate progress evaluation
    if (prompt.includes('Progress Evaluation')) {
      return this.generateEvaluation();
    }

    // Simulate sub-agent work with occasional K-line creation
    return this.generateSubAgentOutput();
  }

  private generateDecomposition(): string {
    return `
I'll analyze this task and break it down into manageable sub-goals.

\`\`\`json
{
  "sub_goals": [
    {
      "id": "setup-types",
      "description": "Define TypeScript types for the feature",
      "tags": ["types", "typescript", "setup"],
      "dependencies": []
    },
    {
      "id": "implement-core",
      "description": "Implement the core logic",
      "tags": ["implementation", "core"],
      "dependencies": ["setup-types"]
    },
    {
      "id": "add-tests",
      "description": "Add unit tests for the implementation",
      "tags": ["testing", "unit-tests"],
      "dependencies": ["implement-core"]
    }
  ],
  "approach": "Start with types, then implement core logic, finally add tests"
}
\`\`\`

This approach prioritizes type safety and testability.
`;
  }

  private generateEvaluation(): string {
    // Simulate progress increasing over iterations
    const progress = Math.min(100, this.callCount * 25);
    const isComplete = progress >= 100;

    return `
Based on my analysis of the changes:

\`\`\`json
{
  "progress_percent": ${progress},
  "is_complete": ${isComplete},
  "should_continue": ${!isComplete},
  "rationale": "${isComplete ? 'All sub-goals completed successfully' : 'Making good progress, continuing with remaining work'}",
  "next_focus": "${isComplete ? '' : 'Continue with next sub-goal'}",
  "simplification_opportunities": ${progress > 50 ? '["Could consolidate some helper functions"]' : '[]'}
}
\`\`\`
`;
  }

  private generateSubAgentOutput(): string {
    // Occasionally generate K-line insights
    if (this.callCount % 2 === 0) {
      return `
I've completed the sub-goal. Here's an important insight I discovered:

<kline>
tags: [typescript, patterns, simplification]
insight: |
  When defining types, prefer using discriminated unions over
  optional fields. This makes the code more type-safe and
  eliminates runtime checks.
</kline>

The implementation is now complete for this sub-goal.
`;
    }

    return `
I've completed the sub-goal successfully. The implementation follows
the existing patterns in the codebase and maintains consistency
with the project's coding style.
`;
  }
}

/**
 * Mock git operations that simulate file changes
 */
class MockGitOps implements GitOps {
  private headCount = 0;

  async getDiff(_since?: string): Promise<{
    filesModified: string[];
    linesAdded: number;
    linesRemoved: number;
  }> {
    // Simulate decreasing changes as we converge
    const baseChanges = Math.max(5, 50 - this.headCount * 10);

    return {
      filesModified: ['src/feature.ts', 'src/types.ts'],
      linesAdded: baseChanges,
      linesRemoved: Math.floor(baseChanges * 0.3),
    };
  }

  async getHead(): Promise<string> {
    this.headCount++;
    return `abc${this.headCount.toString().padStart(4, '0')}`;
  }

  async hasChanges(): Promise<boolean> {
    return true;
  }
}

/**
 * Pretty output handler for the console
 */
const prettyOutput: OutputHandler = {
  log: (msg) => console.log(`\n${msg}`),
  verbose: (msg) => console.log(`  [verbose] ${msg}`),
  error: (msg) => console.error(`\n❌ ${msg}`),
  progress: (iter, total, msg) => {
    const bar = '█'.repeat(iter) + '░'.repeat(total - iter);
    console.log(`\n[${bar}] Iteration ${iter}/${total}: ${msg}`);
  },
};

/**
 * Main example function
 */
async function main() {
  console.log('═'.repeat(60));
  console.log('  Recursive Agents - Mock Example');
  console.log('═'.repeat(60));

  // Create a temporary directory for the example
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'recursive-example-'));
  console.log(`\nWorking directory: ${tempDir}`);

  // Configure the run
  const config: RecursivelyConfig = {
    task: 'Implement a user authentication feature with login and logout',
    projectRoot: tempDir,
    maxIterations: 5,
    maxCost: 50,
    convergenceThreshold: 10,
    convergenceLookback: 3,
    autoPromote: false,
    verbose: true,
    dryRun: false,
  };

  // Create the runner with mock implementations
  const runner = new RecursiveRunner(
    config,
    new MockAgentExecutor(),
    new MockGitOps(),
    prettyOutput
  );

  // Run!
  console.log('\n' + '─'.repeat(60));
  console.log('Starting recursive run...');
  console.log('─'.repeat(60));

  const result = await runner.run();

  // Display results
  console.log('\n' + '═'.repeat(60));
  console.log('  Results');
  console.log('═'.repeat(60));

  console.log(`\nSuccess: ${result.success ? '✓' : '✗'}`);
  console.log(`Iterations: ${result.iterations}`);
  console.log(`Estimated Cost: $${result.totalCost.toFixed(2)}`);
  console.log(`K-lines Created: ${result.klinesCreated}`);
  console.log(`K-lines Promoted: ${result.klinesPromoted.length}`);
  console.log(`K-lines Pruned: ${result.klinesPruned.length}`);

  // Show K-lines directory contents
  console.log('\n' + '─'.repeat(60));
  console.log('K-lines Directory:');
  console.log('─'.repeat(60));

  try {
    const klinesDir = path.join(tempDir, '.klines');
    const insightsDir = path.join(klinesDir, 'insights');

    const indexContent = await fs.readFile(
      path.join(klinesDir, 'index.yaml'),
      'utf-8'
    );
    console.log('\nindex.yaml:');
    console.log(indexContent.substring(0, 500) + '...');

    const insights = await fs.readdir(insightsDir);
    console.log(`\nInsights created: ${insights.length}`);
    for (const file of insights.slice(0, 3)) {
      console.log(`  - ${file}`);
    }
  } catch (e) {
    console.log('  (No K-lines created)');
  }

  // Cleanup
  console.log('\n' + '─'.repeat(60));
  console.log(`Temp directory: ${tempDir}`);
  console.log('(Not cleaning up so you can inspect the files)');

  return result;
}

// Run the example
main()
  .then((result) => {
    process.exit(result.success ? 0 : 1);
  })
  .catch((err) => {
    console.error('Fatal error:', err);
    process.exit(1);
  });
