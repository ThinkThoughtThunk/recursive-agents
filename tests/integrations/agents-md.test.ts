import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  findDocFile,
  getOrCreateDocFile,
  formatKNodeForDoc,
  formatKNodesSection,
  hasKLineSection,
  extractKLineSection,
  extractExistingKLineIds,
  appendKNodesToDoc,
  readKLinesFromDoc,
  KLINE_SECTION_HEADER,
} from '../../src/integrations/agents-md.js';
import type { KNode } from '../../src/types/kline.js';

function createMockKNode(id: string, goal: string, content: string): KNode {
  return {
    id,
    level: 3,
    goal,
    created_at: new Date().toISOString(),
    created_by: 'test-agent',
    content,
    kline: {
      attached_agents: ['implementer'],
      attached_knodes: [],
      level_band: { min: 1, max: 4 },
    },
    agent_success: { implementer: 0.5 },
    activation_count: 5,
    last_activated: new Date().toISOString(),
  };
}

describe('CLAUDE.md / AGENTS.md Integration', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agents-md-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  describe('findDocFile', () => {
    it('should find CLAUDE.md if it exists', async () => {
      await fs.writeFile(path.join(tempDir, 'CLAUDE.md'), '# Test');

      const result = await findDocFile(tempDir);
      expect(result).toBe(path.join(tempDir, 'CLAUDE.md'));
    });

    it('should find AGENTS.md if CLAUDE.md does not exist', async () => {
      await fs.writeFile(path.join(tempDir, 'AGENTS.md'), '# Test');

      const result = await findDocFile(tempDir);
      expect(result).toBe(path.join(tempDir, 'AGENTS.md'));
    });

    it('should prefer CLAUDE.md over AGENTS.md', async () => {
      await fs.writeFile(path.join(tempDir, 'CLAUDE.md'), '# Claude');
      await fs.writeFile(path.join(tempDir, 'AGENTS.md'), '# Agents');

      const result = await findDocFile(tempDir);
      expect(result).toBe(path.join(tempDir, 'CLAUDE.md'));
    });

    it('should return null if neither exists', async () => {
      const result = await findDocFile(tempDir);
      expect(result).toBeNull();
    });
  });

  describe('getOrCreateDocFile', () => {
    it('should return existing file path', async () => {
      await fs.writeFile(path.join(tempDir, 'AGENTS.md'), '# Test');

      const result = await getOrCreateDocFile(tempDir);
      expect(result).toBe(path.join(tempDir, 'AGENTS.md'));
    });

    it('should return CLAUDE.md path if no file exists', async () => {
      const result = await getOrCreateDocFile(tempDir);
      expect(result).toBe(path.join(tempDir, 'CLAUDE.md'));
    });
  });

  describe('formatKNodeForDoc', () => {
    it('should format K-node with metadata', () => {
      const knode = createMockKNode(
        'test-knode-123',
        'Improve auth flow',
        'Always validate tokens before use.'
      );

      const formatted = formatKNodeForDoc(knode);

      expect(formatted).toContain('### test-knode-123 (test-agent)');
      expect(formatted).toContain('**Goal:** Improve auth flow');
      expect(formatted).toContain('Always validate tokens before use.');
      expect(formatted).toContain('---');
    });
  });

  describe('formatKNodesSection', () => {
    it('should format multiple K-nodes as a section', () => {
      const knodes = [
        createMockKNode('knode-1', 'First', 'First insight'),
        createMockKNode('knode-2', 'Second', 'Second insight'),
      ];

      const section = formatKNodesSection(knodes);

      expect(section).toContain(KLINE_SECTION_HEADER);
      expect(section).toContain('### knode-1');
      expect(section).toContain('### knode-2');
      expect(section).toContain('First insight');
      expect(section).toContain('Second insight');
    });

    it('should return empty string for empty array', () => {
      const section = formatKNodesSection([]);
      expect(section).toBe('');
    });
  });

  describe('hasKLineSection', () => {
    it('should return true if section exists', () => {
      const content = `# Project\n\n${KLINE_SECTION_HEADER}\nSome insights`;
      expect(hasKLineSection(content)).toBe(true);
    });

    it('should return false if section does not exist', () => {
      const content = '# Project\n\nSome other content';
      expect(hasKLineSection(content)).toBe(false);
    });
  });

  describe('extractKLineSection', () => {
    it('should extract section from middle of file', () => {
      const content = `# Project\n\nSome intro.\n\n${KLINE_SECTION_HEADER}\n\n### knode-1\nContent here.\n\n## Other Section\n\nMore content.`;

      const { before, section, after } = extractKLineSection(content);

      expect(before).toContain('Some intro.');
      expect(before).not.toContain(KLINE_SECTION_HEADER);
      expect(section).toContain(KLINE_SECTION_HEADER);
      expect(section).toContain('knode-1');
      expect(after).toContain('## Other Section');
    });

    it('should handle section at end of file', () => {
      const content = `# Project\n\n${KLINE_SECTION_HEADER}\n\n### knode-1\nContent here.`;

      const { before, section, after } = extractKLineSection(content);

      expect(before).toContain('# Project');
      expect(section).toContain('knode-1');
      expect(after).toBe('');
    });

    it('should handle no section', () => {
      const content = '# Project\n\nNo K-lines here.';

      const { before, section, after } = extractKLineSection(content);

      expect(before).toBe(content);
      expect(section).toBe('');
      expect(after).toBe('');
    });
  });

  describe('extractExistingKLineIds', () => {
    it('should extract K-line IDs from section', () => {
      const section = `${KLINE_SECTION_HEADER}\n\n### knode-abc-123\nContent.\n\n### knode-def-456\nMore content.`;

      const ids = extractExistingKLineIds(section);

      expect(ids.has('knode-abc-123')).toBe(true);
      expect(ids.has('knode-def-456')).toBe(true);
      expect(ids.size).toBe(2);
    });

    it('should return empty set for no IDs', () => {
      const ids = extractExistingKLineIds('No K-lines here');
      expect(ids.size).toBe(0);
    });
  });

  describe('appendKNodesToDoc', () => {
    it('should create new CLAUDE.md with K-nodes', async () => {
      const knodes = [
        createMockKNode('test-knode-1', 'Auth', 'Auth insight'),
      ];

      const result = await appendKNodesToDoc(tempDir, knodes);

      expect(result.success).toBe(true);
      expect(result.knodesAdded).toBe(1);
      expect(result.filePath).toContain('CLAUDE.md');

      const content = await fs.readFile(result.filePath, 'utf-8');
      expect(content).toContain(KLINE_SECTION_HEADER);
      expect(content).toContain('test-knode-1');
      expect(content).toContain('Auth insight');
    });

    it('should append to existing file', async () => {
      await fs.writeFile(
        path.join(tempDir, 'CLAUDE.md'),
        '# My Project\n\nSome existing content.'
      );

      const knodes = [
        createMockKNode('new-knode', 'New', 'New insight'),
      ];

      const result = await appendKNodesToDoc(tempDir, knodes);

      expect(result.success).toBe(true);

      const content = await fs.readFile(result.filePath, 'utf-8');
      expect(content).toContain('# My Project');
      expect(content).toContain('Some existing content');
      expect(content).toContain(KLINE_SECTION_HEADER);
      expect(content).toContain('new-knode');
    });

    it('should append to existing K-line section', async () => {
      const existingContent = `# Project\n\n${KLINE_SECTION_HEADER}\n\n### existing-knode (test-agent)\nExisting insight.\n\n---\n`;
      await fs.writeFile(path.join(tempDir, 'CLAUDE.md'), existingContent);

      const knodes = [
        createMockKNode('new-knode', 'New', 'New insight'),
      ];

      const result = await appendKNodesToDoc(tempDir, knodes);

      expect(result.success).toBe(true);

      const content = await fs.readFile(result.filePath, 'utf-8');
      expect(content).toContain('existing-knode');
      expect(content).toContain('new-knode');

      const headerCount = (content.match(/## K-line Insights/g) || []).length;
      expect(headerCount).toBe(1);
    });

    it('should deduplicate K-nodes by ID', async () => {
      const existingContent = `# Project\n\n${KLINE_SECTION_HEADER}\n\n### duplicate-knode (test-agent)\nOriginal content.\n\n---\n`;
      await fs.writeFile(path.join(tempDir, 'CLAUDE.md'), existingContent);

      const knodes = [
        createMockKNode('duplicate-knode', 'Dup', 'Updated content'),
        createMockKNode('new-knode', 'New', 'New insight'),
      ];

      const result = await appendKNodesToDoc(tempDir, knodes, {
        deduplicateById: true,
      });

      expect(result.success).toBe(true);
      expect(result.knodesAdded).toBe(1);

      const content = await fs.readFile(result.filePath, 'utf-8');
      expect(content).toContain('Original content');
      expect(content).toContain('new-knode');
    });

    it('should handle empty K-nodes array', async () => {
      const result = await appendKNodesToDoc(tempDir, []);

      expect(result.success).toBe(true);
      expect(result.knodesAdded).toBe(0);
      expect(result.message).toContain('No K-nodes');
    });

    it('should respect createIfMissing option', async () => {
      const knodes = [createMockKNode('test', 'Goal', 'Content')];

      const result = await appendKNodesToDoc(tempDir, knodes, {
        createIfMissing: false,
      });

      expect(result.success).toBe(false);
      expect(result.message).toContain('createIfMissing is false');
    });
  });

  describe('readKLinesFromDoc', () => {
    it('should read K-line IDs from existing file', async () => {
      const content = `# Project\n\n${KLINE_SECTION_HEADER}\n\n### knode-abc\nContent.\n\n### knode-def\nMore content.\n`;
      await fs.writeFile(path.join(tempDir, 'CLAUDE.md'), content);

      const result = await readKLinesFromDoc(tempDir);

      expect(result.filePath).toContain('CLAUDE.md');
      expect(result.klineIds).toContain('knode-abc');
      expect(result.klineIds).toContain('knode-def');
    });

    it('should return empty array if no file exists', async () => {
      const result = await readKLinesFromDoc(tempDir);

      expect(result.filePath).toBeNull();
      expect(result.klineIds).toEqual([]);
    });
  });
});
