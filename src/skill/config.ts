/**
 * Configuration for the /recursively skill
 */

import type { ProviderType } from '../integrations/provider.js';

export interface RecursivelyConfig {
  /** Maximum number of iterations before stopping */
  maxIterations: number;

  /** Maximum cost in USD (approximate) */
  maxCost: number;

  /** Lines changed threshold for convergence detection */
  convergenceThreshold: number;

  /** Number of iterations to look back for convergence */
  convergenceLookback: number;

  /** Auto-append promoted K-nodes to AGENTS.md */
  autoPromote: boolean;

  /** Show detailed K-node activation logs */
  verbose: boolean;

  /** Plan decomposition without executing */
  dryRun: boolean;

  /** Path to the project root (where .klines/ will be created) */
  projectRoot: string;

  /** The original task description from the user */
  task: string;

  /** LLM provider to use */
  provider: ProviderType;

  /** Model to use with the provider */
  providerModel?: string;
}

export const DEFAULT_CONFIG: Omit<RecursivelyConfig, 'projectRoot' | 'task'> = {
  maxIterations: 20,
  maxCost: 50,
  convergenceThreshold: 10,
  convergenceLookback: 3,
  autoPromote: false,
  verbose: false,
  dryRun: false,
  provider: 'claude-code',
};

/**
 * Parse command line arguments for /recursively skill
 *
 * Usage: /recursively "task description" [--flags]
 *
 * Flags:
 *   --max-iterations <n>       Maximum iterations (default: 20)
 *   --max-cost <n>            Maximum cost in USD (default: 50)
 *   --convergence-threshold <n> Lines changed threshold (default: 10)
 *   --auto-promote            Auto-append to AGENTS.md
 *   --verbose                 Show detailed K-node activation logs
 *   --dry-run                 Plan only, don't execute
 *   --provider <type>         LLM provider: claude-code, copilot, openai (default: claude-code)
 *   --model <name>            Model to use with provider (e.g., gpt-codex-5.2)
 */
export function parseArgs(
  args: string,
  projectRoot: string
): RecursivelyConfig {
  const config: RecursivelyConfig = {
    ...DEFAULT_CONFIG,
    projectRoot,
    task: '',
  };

  // Extract quoted task description
  const taskMatch = args.match(/^["'](.+?)["']\s*(.*)$/s) || args.match(/^(\S+)\s*(.*)$/);

  if (!taskMatch) {
    throw new Error('Usage: /recursively "task description" [--flags]');
  }

  config.task = taskMatch[1].trim();
  const flagsStr = taskMatch[2] || '';

  // Parse flags with values (including string values)
  const flagWithValueRegex = /--(\w+[-\w]*)\s+([^\s-][^\s]*)/g;
  let match;

  while ((match = flagWithValueRegex.exec(flagsStr)) !== null) {
    const flag = match[1];
    const value = match[2];

    switch (flag) {
      case 'max-iterations':
        config.maxIterations = parseInt(value, 10) || DEFAULT_CONFIG.maxIterations;
        break;
      case 'max-cost':
        config.maxCost = parseInt(value, 10) || DEFAULT_CONFIG.maxCost;
        break;
      case 'convergence-threshold':
        config.convergenceThreshold = parseInt(value, 10) || DEFAULT_CONFIG.convergenceThreshold;
        break;
      case 'provider':
        if (['claude-code', 'copilot', 'openai', 'custom'].includes(value)) {
          config.provider = value as ProviderType;
        }
        break;
      case 'model':
        config.providerModel = value;
        break;
    }
  }

  // Parse boolean flags
  if (flagsStr.includes('--auto-promote')) {
    config.autoPromote = true;
  }
  if (flagsStr.includes('--verbose')) {
    config.verbose = true;
  }
  if (flagsStr.includes('--dry-run')) {
    config.dryRun = true;
  }

  if (!config.task) {
    throw new Error('Task description is required');
  }

  return config;
}
