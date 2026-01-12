import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { KNodeStore } from '../../src/klines/store.js';
import type { CreateKNodeOptions } from '../../src/types/kline.js';

describe('KNodeStore (V2)', () => {
  let tempDir: string;
  let store: KNodeStore;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'knode-test-'));
    store = new KNodeStore(tempDir);
    await store.initialize();
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  describe('initialize', () => {
    it('should create the directory structure', async () => {
      const dirs = ['.klines', '.klines/nodes', '.klines/promoted', '.klines/archived'];

      for (const dir of dirs) {
        const stat = await fs.stat(path.join(tempDir, dir));
        expect(stat.isDirectory()).toBe(true);
      }
    });

    it('should create an empty index file', async () => {
      const index = await store.loadIndex();
      expect(index.version).toBe(2);
      expect(index.knodes).toEqual([]);
      expect(index.total_runs).toBe(0);
    });

    it('should not overwrite existing index', async () => {
      await store.createKNode({
        created_by: 'implementer',
        goal: 'Test goal',
        content: 'Test insight',
        active_agents: ['implementer', 'debugger'],
      });

      await store.initialize();

      const index = await store.loadIndex();
      expect(index.knodes.length).toBe(1);
    });
  });

  describe('createKNode', () => {
    it('should create a K-node file and update index', async () => {
      const options: CreateKNodeOptions = {
        created_by: 'debugger',
        goal: 'Fix authentication bug',
        content: 'Always validate token expiry before making requests.',
        active_agents: ['debugger', 'implementer', 'tester'],
      };

      const knode = await store.createKNode(options);

      // Check K-node properties
      expect(knode.id).toMatch(/^fix-authentication-bug-/);
      expect(knode.created_by).toBe('debugger');
      expect(knode.goal).toBe('Fix authentication bug');
      expect(knode.level).toBe(2); // debugger is level 2
      expect(knode.content).toBe(options.content);
      expect(knode.activation_count).toBe(0);
      expect(knode.last_activated).toBeNull();

      // Check level band (debugger level 2: min=1, max=3)
      expect(knode.kline.level_band.min).toBe(1);
      expect(knode.kline.level_band.max).toBe(3);

      // Check attached agents (filtered by level band)
      // debugger(2), implementer(3), tester(2) - all within band 1-3
      expect(knode.kline.attached_agents).toContain('debugger');
      expect(knode.kline.attached_agents).toContain('implementer');
      expect(knode.kline.attached_agents).toContain('tester');

      // Check agent success scores initialized to 0.5
      for (const agent of knode.kline.attached_agents) {
        expect(knode.agent_success[agent]).toBe(0.5);
      }

      // Check index was updated
      const index = await store.loadIndex();
      expect(index.knodes.length).toBe(1);
      expect(index.knodes[0].id).toBe(knode.id);
    });

    it('should filter agents by level band', async () => {
      // Coordinator (level 5) creates a K-node - should not attach to level 1 agents
      const knode = await store.createKNode({
        created_by: 'coordinator',
        goal: 'High-level task',
        content: 'Architectural insight',
        active_agents: ['coordinator', 'architect', 'implementer', 'formatter'],
      });

      // Coordinator level 5: band min=3, max=5 (asymmetric reach)
      expect(knode.kline.level_band.min).toBe(3);
      expect(knode.kline.level_band.max).toBe(5);

      // formatter (level 1) should be filtered out
      expect(knode.kline.attached_agents).not.toContain('formatter');
      // architect (4) and implementer (3) should be included
      expect(knode.kline.attached_agents).toContain('architect');
      expect(knode.kline.attached_agents).toContain('implementer');
    });
  });

  describe('readKNode', () => {
    it('should read an existing K-node', async () => {
      const created = await store.createKNode({
        created_by: 'implementer',
        goal: 'Test goal',
        content: 'Test content',
        active_agents: ['implementer'],
      });

      const read = await store.readKNode(created.id);
      expect(read).not.toBeNull();
      expect(read!.id).toBe(created.id);
      expect(read!.content).toBe('Test content');
    });

    it('should return null for non-existent K-node', async () => {
      const result = await store.readKNode('non-existent-id');
      expect(result).toBeNull();
    });
  });

  describe('updateKNode', () => {
    it('should increment activation count', async () => {
      const knode = await store.createKNode({
        created_by: 'implementer',
        goal: 'Test',
        content: 'Test',
        active_agents: ['implementer'],
      });

      const updated = await store.updateKNode(knode.id, {
        incrementActivation: true,
      });

      expect(updated!.activation_count).toBe(1);
      expect(updated!.last_activated).not.toBeNull();

      const index = await store.loadIndex();
      expect(index.knodes[0].activation_count).toBe(1);
    });

    it('should update per-agent success score', async () => {
      const knode = await store.createKNode({
        created_by: 'debugger',
        goal: 'Test',
        content: 'Test',
        active_agents: ['debugger', 'tester'],
      });

      // Update score for debugger only
      // Initial score is 0.5, with 1.0 quality and 0.8 blend:
      // 0.5 * 0.8 + 1.0 * 0.2 = 0.6
      const updated = await store.updateKNode(knode.id, {
        iterationQuality: 1.0,
        forAgent: 'debugger',
      });

      expect(updated!.agent_success['debugger']).toBeCloseTo(0.6);
      expect(updated!.agent_success['tester']).toBe(0.5); // unchanged
    });

    it('should update all agent scores when no forAgent specified', async () => {
      const knode = await store.createKNode({
        created_by: 'debugger',
        goal: 'Test',
        content: 'Test',
        active_agents: ['debugger', 'tester'],
      });

      const updated = await store.updateKNode(knode.id, {
        iterationQuality: 1.0,
      });

      expect(updated!.agent_success['debugger']).toBeCloseTo(0.6);
      expect(updated!.agent_success['tester']).toBeCloseTo(0.6);
    });
  });

  describe('archiveKNode', () => {
    it('should move K-node to archived directory', async () => {
      const knode = await store.createKNode({
        created_by: 'implementer',
        goal: 'To be archived',
        content: 'Content',
        active_agents: ['implementer'],
      });

      const result = await store.archiveKNode(knode.id);
      expect(result).toBe(true);

      // Should be removed from index
      const index = await store.loadIndex();
      expect(index.knodes.length).toBe(0);

      // Should not be readable anymore
      const read = await store.readKNode(knode.id);
      expect(read).toBeNull();

      // Should exist in archived directory
      const archivedPath = path.join(tempDir, '.klines/archived', `${knode.id}.knode.yaml`);
      const stat = await fs.stat(archivedPath);
      expect(stat.isFile()).toBe(true);
    });

    it('should return false for non-existent K-node', async () => {
      const result = await store.archiveKNode('non-existent');
      expect(result).toBe(false);
    });
  });

  describe('promoteKNode', () => {
    it('should copy K-node to promoted directory', async () => {
      const knode = await store.createKNode({
        created_by: 'implementer',
        goal: 'Important insight',
        content: 'High-value content',
        active_agents: ['implementer'],
      });

      const result = await store.promoteKNode(knode.id);
      expect(result).toBe(true);

      // Should still exist in original location
      const read = await store.readKNode(knode.id);
      expect(read).not.toBeNull();

      // Should also exist in promoted directory
      const promotedPath = path.join(tempDir, '.klines/promoted', `${knode.id}.knode.yaml`);
      const stat = await fs.stat(promotedPath);
      expect(stat.isFile()).toBe(true);
    });
  });

  describe('listKNodes', () => {
    it('should list all K-nodes in index', async () => {
      await store.createKNode({ created_by: 'implementer', goal: 'A', content: 'A', active_agents: ['implementer'] });
      await store.createKNode({ created_by: 'debugger', goal: 'B', content: 'B', active_agents: ['debugger'] });
      await store.createKNode({ created_by: 'tester', goal: 'C', content: 'C', active_agents: ['tester'] });

      const list = await store.listKNodes();
      expect(list.length).toBe(3);
    });
  });

  describe('getKNodesByAgent', () => {
    it('should filter K-nodes by attached agent', async () => {
      await store.createKNode({ created_by: 'debugger', goal: 'A', content: 'A', active_agents: ['debugger', 'implementer'] });
      await store.createKNode({ created_by: 'tester', goal: 'B', content: 'B', active_agents: ['tester'] });
      await store.createKNode({ created_by: 'debugger', goal: 'C', content: 'C', active_agents: ['debugger', 'tester'] });

      const debuggerNodes = await store.getKNodesByAgent('debugger');
      expect(debuggerNodes.length).toBe(2);

      const testerNodes = await store.getKNodesByAgent('tester');
      expect(testerNodes.length).toBe(2);

      const implementerNodes = await store.getKNodesByAgent('implementer');
      expect(implementerNodes.length).toBe(1);
    });
  });

  describe('getKNodesInLevelBand', () => {
    it('should filter K-nodes by level band', async () => {
      // Create K-nodes at different levels
      await store.createKNode({ created_by: 'coordinator', goal: 'High', content: 'A', active_agents: ['coordinator'] }); // level 5, band 3-5
      await store.createKNode({ created_by: 'implementer', goal: 'Mid', content: 'B', active_agents: ['implementer'] }); // level 3, band 1-4
      await store.createKNode({ created_by: 'formatter', goal: 'Low', content: 'C', active_agents: ['formatter'] }); // level 1, band 1-2

      // Level 3 agent should see K-nodes with bands including level 3
      const level3Nodes = await store.getKNodesInLevelBand(3);
      expect(level3Nodes.length).toBe(2); // High (3-5) and Mid (1-4)

      // Level 1 agent should see K-nodes with bands including level 1
      const level1Nodes = await store.getKNodesInLevelBand(1);
      expect(level1Nodes.length).toBe(2); // Mid (1-4) and Low (1-2)
    });
  });

  describe('incrementRunCount', () => {
    it('should increment and return run count', async () => {
      expect(await store.incrementRunCount()).toBe(1);
      expect(await store.incrementRunCount()).toBe(2);
      expect(await store.incrementRunCount()).toBe(3);

      const index = await store.loadIndex();
      expect(index.total_runs).toBe(3);
    });
  });

  describe('getPromotableKNodes', () => {
    it('should return K-nodes meeting promotion criteria', async () => {
      const k1 = await store.createKNode({
        created_by: 'implementer',
        goal: 'Low activation',
        content: 'Low',
        active_agents: ['implementer'],
      });

      const k2 = await store.createKNode({
        created_by: 'implementer',
        goal: 'High activation low score',
        content: 'Medium',
        active_agents: ['implementer'],
      });

      const k3 = await store.createKNode({
        created_by: 'implementer',
        goal: 'High activation high score',
        content: 'High',
        active_agents: ['implementer'],
      });

      // Simulate activations and success
      for (let i = 0; i < 10; i++) {
        await store.updateKNode(k2.id, { incrementActivation: true, iterationQuality: 0.3 });
        await store.updateKNode(k3.id, { incrementActivation: true, iterationQuality: 0.95 });
      }

      const promotable = await store.getPromotableKNodes(3, 0.7);

      // Only k3 should be promotable
      expect(promotable.length).toBe(1);
      expect(promotable[0].id).toBe(k3.id);
    });
  });
});
