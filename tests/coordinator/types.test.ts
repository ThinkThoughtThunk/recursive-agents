import { describe, it, expect } from 'vitest';
import {
  parseTaskDecomposition,
  parseProgressEvaluation,
  extractKNodeInsights,
} from '../../src/coordinator/types.js';

describe('Coordinator Types', () => {
  describe('parseTaskDecomposition', () => {
    it('should parse valid JSON decomposition with agents', () => {
      const output = `
Here's my analysis of the task:

\`\`\`json
{
  "sub_goals": [
    {
      "id": "auth-setup",
      "description": "Set up authentication middleware",
      "agent": "implementer",
      "dependencies": []
    },
    {
      "id": "jwt-tokens",
      "description": "Implement JWT token generation",
      "agent": "implementer",
      "dependencies": ["auth-setup"]
    }
  ],
  "approach": "Start with middleware, then add token logic",
  "agents": [
    {
      "name": "docs-writer",
      "level": 2,
      "description": "Update documentation for auth flows"
    }
  ]
}
\`\`\`

This approach prioritizes...
`;

      const result = parseTaskDecomposition(output);

      expect(result).not.toBeNull();
      expect(result!.sub_goals).toHaveLength(2);
      expect(result!.sub_goals[0].id).toBe('auth-setup');
      expect(result!.sub_goals[0].agent).toBe('implementer');
      expect(result!.sub_goals[1].dependencies).toEqual(['auth-setup']);
      expect(result!.approach).toBe('Start with middleware, then add token logic');
      expect(result!.agents).toEqual([
        {
          name: 'docs-writer',
          level: 2,
          description: 'Update documentation for auth flows',
        },
      ]);
    });

    it('should handle missing optional fields', () => {
      const output = `
\`\`\`json
{
  "sub_goals": [
    {
      "description": "Do the thing"
    }
  ]
}
\`\`\`
`;

      const result = parseTaskDecomposition(output);

      expect(result).not.toBeNull();
      expect(result!.sub_goals[0].id).toBe('goal-1');
      expect(result!.sub_goals[0].agent).toBe('implementer');
      expect(result!.sub_goals[0].dependencies).toEqual([]);
      expect(result!.approach).toBe('');
    });

    it('should return null for invalid JSON', () => {
      const output = `
\`\`\`json
{ invalid json here
\`\`\`
`;

      const result = parseTaskDecomposition(output);
      expect(result).toBeNull();
    });

    it('should return null for missing JSON block', () => {
      const output = 'No JSON here, just text about the task.';

      const result = parseTaskDecomposition(output);
      expect(result).toBeNull();
    });

    it('should return null for JSON without sub_goals', () => {
      const output = `
\`\`\`json
{
  "something_else": "not a decomposition"
}
\`\`\`
`;

      const result = parseTaskDecomposition(output);
      expect(result).toBeNull();
    });
  });

  describe('parseProgressEvaluation', () => {
    it('should parse valid progress evaluation', () => {
      const output = `
Based on my analysis:

\`\`\`json
{
  "progress_percent": 75,
  "is_complete": false,
  "should_continue": true,
  "rationale": "Good progress on auth, need to finish token refresh",
  "next_focus": "Implement token refresh logic",
  "simplification_opportunities": ["Could consolidate error handlers"]
}
\`\`\`
`;

      const result = parseProgressEvaluation(output);

      expect(result).not.toBeNull();
      expect(result!.progress_percent).toBe(75);
      expect(result!.is_complete).toBe(false);
      expect(result!.should_continue).toBe(true);
      expect(result!.rationale).toBe('Good progress on auth, need to finish token refresh');
      expect(result!.next_focus).toBe('Implement token refresh logic');
      expect(result!.simplification_opportunities).toEqual(['Could consolidate error handlers']);
    });

    it('should handle completion state', () => {
      const output = `
\`\`\`json
{
  "progress_percent": 100,
  "is_complete": true,
  "should_continue": false,
  "rationale": "All requirements met and tests passing",
  "next_focus": "",
  "simplification_opportunities": []
}
\`\`\`
`;

      const result = parseProgressEvaluation(output);

      expect(result).not.toBeNull();
      expect(result!.progress_percent).toBe(100);
      expect(result!.is_complete).toBe(true);
      expect(result!.should_continue).toBe(false);
    });

    it('should use defaults for missing fields', () => {
      const output = `
\`\`\`json
{
  "progress_percent": 50
}
\`\`\`
`;

      const result = parseProgressEvaluation(output);

      expect(result).not.toBeNull();
      expect(result!.progress_percent).toBe(50);
      expect(result!.is_complete).toBe(false);
      expect(result!.should_continue).toBe(true);
      expect(result!.rationale).toBe('');
      expect(result!.simplification_opportunities).toEqual([]);
    });

    it('should return null for non-progress JSON', () => {
      const output = `
\`\`\`json
{
  "sub_goals": []
}
\`\`\`
`;

      const result = parseProgressEvaluation(output);
      expect(result).toBeNull();
    });
  });

  describe('extractKNodeInsights', () => {
    it('should extract single K-node insight', () => {
      const output = `
I found an important insight:

<knode>
goal: Prevent token refresh race conditions
insight: |
  Token refresh can fail silently when multiple requests
  trigger concurrent refreshes. Use a mutex to serialize.
</knode>

Continuing with implementation...
`;

      const insights = extractKNodeInsights(output, 'test-agent');

      expect(insights).toHaveLength(1);
      expect(insights[0].goal).toBe('Prevent token refresh race conditions');
      expect(insights[0].insight).toContain('Token refresh can fail silently');
      expect(insights[0].createdBy).toBe('test-agent');
      expect(insights[0].activeAgents).toEqual(['test-agent']);
    });

    it('should extract multiple K-node insights', () => {
      const output = `
<knode>
goal: Validate API responses
insight: |
  Always check response status before parsing JSON.
</knode>

Some other content here.

<knode>
goal: Stabilize tests
insight: |
  Mock external APIs to avoid flaky tests.
</knode>
`;

      const insights = extractKNodeInsights(output, 'test-agent');

      expect(insights).toHaveLength(2);
      expect(insights[0].goal).toContain('Validate');
      expect(insights[1].goal).toContain('Stabilize');
    });

    it('should skip K-nodes with empty goal or insight', () => {
      const output = `
<knode>
goal:
insight: |
  Missing goal.
</knode>

<knode>
goal: Missing insight
insight: |
</knode>
`;

      const insights = extractKNodeInsights(output, 'test-agent');

      expect(insights).toHaveLength(0);
    });
  });
});
