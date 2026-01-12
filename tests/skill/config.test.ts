import { describe, it, expect } from 'vitest';
import { parseArgs, DEFAULT_CONFIG } from '../../src/skill/config.js';

describe('Skill Config', () => {
  describe('parseArgs', () => {
    it('should parse quoted task description', () => {
      const config = parseArgs('"Implement user authentication"', '/project');

      expect(config.task).toBe('Implement user authentication');
      expect(config.projectRoot).toBe('/project');
    });

    it('should parse single-quoted task', () => {
      const config = parseArgs("'Fix the login bug'", '/project');

      expect(config.task).toBe('Fix the login bug');
    });

    it('should parse task with flags', () => {
      const config = parseArgs(
        '"Add new feature" --max-iterations 30 --verbose',
        '/project'
      );

      expect(config.task).toBe('Add new feature');
      expect(config.maxIterations).toBe(30);
      expect(config.verbose).toBe(true);
    });

    it('should use default values when flags not provided', () => {
      const config = parseArgs('"Simple task"', '/project');

      expect(config.maxIterations).toBe(DEFAULT_CONFIG.maxIterations);
      expect(config.maxCost).toBe(DEFAULT_CONFIG.maxCost);
      expect(config.convergenceThreshold).toBe(DEFAULT_CONFIG.convergenceThreshold);
      expect(config.autoPromote).toBe(false);
      expect(config.verbose).toBe(false);
      expect(config.dryRun).toBe(false);
    });

    it('should parse all numeric flags', () => {
      const config = parseArgs(
        '"Task" --max-iterations 50 --max-cost 100 --convergence-threshold 5',
        '/project'
      );

      expect(config.maxIterations).toBe(50);
      expect(config.maxCost).toBe(100);
      expect(config.convergenceThreshold).toBe(5);
    });

    it('should parse boolean flags', () => {
      const config = parseArgs(
        '"Task" --auto-promote --verbose --dry-run',
        '/project'
      );

      expect(config.autoPromote).toBe(true);
      expect(config.verbose).toBe(true);
      expect(config.dryRun).toBe(true);
    });

    it('should handle flags in any order', () => {
      const config = parseArgs(
        '"Task" --verbose --max-iterations 15 --auto-promote',
        '/project'
      );

      expect(config.verbose).toBe(true);
      expect(config.maxIterations).toBe(15);
      expect(config.autoPromote).toBe(true);
    });

    it('should throw error for missing task', () => {
      expect(() => parseArgs('', '/project')).toThrow(
        'Usage: /recursively "task description" [--flags]'
      );
    });

    it('should parse unquoted single-word task', () => {
      const config = parseArgs('refactor', '/project');

      expect(config.task).toBe('refactor');
    });

    it('should handle task with special characters', () => {
      const config = parseArgs(
        '"Fix bug in auth.ts:42 - token refresh"',
        '/project'
      );

      expect(config.task).toBe('Fix bug in auth.ts:42 - token refresh');
    });

    it('should handle multiline task description', () => {
      const config = parseArgs(
        '"Implement feature:\n- Add login\n- Add logout"',
        '/project'
      );

      expect(config.task).toContain('Implement feature:');
      expect(config.task).toContain('Add login');
    });
  });
});
