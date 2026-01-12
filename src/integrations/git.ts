/**
 * Git Operations Implementation
 *
 * Provides change tracking using git commands.
 */

import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import type { GitOps } from '../iteration/loop.js';

const execAsync = promisify(exec);

/**
 * Execute a git command and return stdout
 */
async function gitCommand(cwd: string, args: string): Promise<string> {
  try {
    const { stdout } = await execAsync(`git ${args}`, {
      cwd,
      maxBuffer: 10 * 1024 * 1024, // 10MB buffer for large diffs
    });
    return stdout.trim();
  } catch (error) {
    // Git command failed - might not be in a repo
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Git command failed: git ${args}\n${message}`);
  }
}

/**
 * Parse git diff --stat output to count lines
 */
function parseDiffStat(output: string): {
  filesModified: string[];
  linesAdded: number;
  linesRemoved: number;
} {
  const lines = output.split('\n').filter((l) => l.trim());
  const filesModified: string[] = [];
  let linesAdded = 0;
  let linesRemoved = 0;

  for (const line of lines) {
    // Match file stat lines like: "src/file.ts | 10 ++++---"
    const fileMatch = line.match(/^\s*(.+?)\s*\|\s*(\d+)/);
    if (fileMatch) {
      filesModified.push(fileMatch[1].trim());

      // Count + and - characters
      const plusCount = (line.match(/\+/g) || []).length;
      const minusCount = (line.match(/-/g) || []).length;
      linesAdded += plusCount;
      linesRemoved += minusCount;
    }

    // Match summary line like: "3 files changed, 45 insertions(+), 12 deletions(-)"
    const summaryMatch = line.match(
      /(\d+)\s+files?\s+changed(?:,\s*(\d+)\s+insertions?\(\+\))?(?:,\s*(\d+)\s+deletions?\(-\))?/
    );
    if (summaryMatch) {
      linesAdded = parseInt(summaryMatch[2] || '0', 10);
      linesRemoved = parseInt(summaryMatch[3] || '0', 10);
    }
  }

  return { filesModified, linesAdded, linesRemoved };
}

/**
 * Git operations implementation using actual git commands
 */
export class GitOpsImpl implements GitOps {
  private cwd: string;

  constructor(cwd: string) {
    this.cwd = cwd;
  }

  /**
   * Get diff statistics since a given commit
   */
  async getDiff(since?: string): Promise<{
    filesModified: string[];
    linesAdded: number;
    linesRemoved: number;
  }> {
    try {
      const ref = since || 'HEAD~1';
      const output = await gitCommand(this.cwd, `diff --stat ${ref}`);

      if (!output) {
        return { filesModified: [], linesAdded: 0, linesRemoved: 0 };
      }

      return parseDiffStat(output);
    } catch {
      // No previous commit or not in git repo
      return { filesModified: [], linesAdded: 0, linesRemoved: 0 };
    }
  }

  /**
   * Get the current HEAD commit hash
   */
  async getHead(): Promise<string> {
    try {
      return await gitCommand(this.cwd, 'rev-parse HEAD');
    } catch {
      return 'no-git';
    }
  }

  /**
   * Check if working directory has uncommitted changes
   */
  async hasChanges(): Promise<boolean> {
    try {
      const status = await gitCommand(this.cwd, 'status --porcelain');
      return status.length > 0;
    } catch {
      return false;
    }
  }

  /**
   * Get the diff of staged changes
   */
  async getStagedDiff(): Promise<string> {
    try {
      return await gitCommand(this.cwd, 'diff --cached');
    } catch {
      return '';
    }
  }

  /**
   * Get list of changed files (staged and unstaged)
   */
  async getChangedFiles(): Promise<string[]> {
    try {
      const output = await gitCommand(this.cwd, 'status --porcelain');
      return output
        .split('\n')
        .filter((l) => l.trim())
        .map((l) => l.substring(3).trim());
    } catch {
      return [];
    }
  }
}

/**
 * Create a GitOps instance for a directory
 */
export function createGitOps(cwd: string): GitOps {
  return new GitOpsImpl(cwd);
}
