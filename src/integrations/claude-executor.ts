/**
 * Claude Code Agent Executor
 *
 * This module provides an AgentExecutor implementation that wraps
 * Claude Code's Task tool for spawning sub-agents.
 *
 * NOTE: This is designed to be used within a Claude Code skill context.
 * The actual Task tool invocation would be handled by the skill runner.
 */

import type { AgentExecutor } from '../iteration/loop.js';

/**
 * Interface for invoking Claude Code's Task tool
 *
 * This should be provided by the skill context when running inside Claude Code.
 */
export interface TaskToolInvoker {
  /**
   * Invoke the Task tool to spawn a sub-agent
   *
   * @param prompt - The prompt for the sub-agent
   * @param subagentType - The type of sub-agent to spawn
   * @param description - Short description for the task
   * @returns The sub-agent's output
   */
  invoke(
    prompt: string,
    subagentType: string,
    description: string
  ): Promise<string>;
}

/**
 * Agent executor that uses Claude Code's Task tool
 */
export class ClaudeCodeExecutor implements AgentExecutor {
  private taskInvoker: TaskToolInvoker;
  private defaultSubagentType: string;

  constructor(
    taskInvoker: TaskToolInvoker,
    defaultSubagentType: string = 'general-purpose'
  ) {
    this.taskInvoker = taskInvoker;
    this.defaultSubagentType = defaultSubagentType;
  }

  /**
   * Execute a prompt using the Task tool
   */
  async execute(prompt: string, systemPrompt?: string): Promise<string> {
    // Combine system prompt with user prompt if provided
    const fullPrompt = systemPrompt
      ? `${systemPrompt}\n\n---\n\n${prompt}`
      : prompt;

    // Determine description from prompt
    const description = this.extractDescription(prompt);

    return this.taskInvoker.invoke(
      fullPrompt,
      this.defaultSubagentType,
      description
    );
  }

  /**
   * Extract a short description from the prompt
   */
  private extractDescription(prompt: string): string {
    // Take first line or first 50 chars
    const firstLine = prompt.split('\n')[0];
    if (firstLine.length <= 50) {
      return firstLine;
    }
    return firstLine.substring(0, 47) + '...';
  }
}

/**
 * Simulated executor for testing outside Claude Code
 *
 * This can be used for local development and testing.
 */
export class SimulatedClaudeExecutor implements AgentExecutor {
  private responseGenerator: (prompt: string) => Promise<string>;

  constructor(responseGenerator?: (prompt: string) => Promise<string>) {
    this.responseGenerator = responseGenerator || this.defaultGenerator;
  }

  async execute(prompt: string, _systemPrompt?: string): Promise<string> {
    return this.responseGenerator(prompt);
  }

  private async defaultGenerator(prompt: string): Promise<string> {
    // Simple simulation based on prompt content
    if (prompt.includes('decompose') || prompt.includes('sub-goals')) {
      return `
\`\`\`json
{
  "sub_goals": [
    {
      "id": "implementation",
      "description": "Implement the requested feature",
      "tags": ["implementation"],
      "dependencies": []
    }
  ],
  "approach": "Direct implementation"
}
\`\`\`
`;
    }

    if (prompt.includes('Progress Evaluation') || prompt.includes('evaluate')) {
      return `
\`\`\`json
{
  "progress_percent": 100,
  "is_complete": true,
  "should_continue": false,
  "rationale": "Task completed",
  "next_focus": "",
  "simplification_opportunities": []
}
\`\`\`
`;
    }

    return 'Task completed successfully.';
  }
}

/**
 * Factory for creating appropriate executor based on environment
 */
export function createExecutor(
  taskInvoker?: TaskToolInvoker
): AgentExecutor {
  if (taskInvoker) {
    return new ClaudeCodeExecutor(taskInvoker);
  }

  // Fallback to simulated executor
  console.warn(
    'No TaskToolInvoker provided, using simulated executor. ' +
    'This is fine for testing but won\'t work in production.'
  );
  return new SimulatedClaudeExecutor();
}
