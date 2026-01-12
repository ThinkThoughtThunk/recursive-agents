import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { KLineStore } from '../../src/klines/store.js';
import type { CreateKLineOptions, KLine } from '../../src/types/kline.js';

describe('KLineStore', () => {
  let tempDir: string;
  let store: KLineStore;

  beforeEach(async () => {
    // Create a temporary directory for each test
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kline-test-'));
    store = new KLineStore(tempDir);
    await store.initialize();
  });

  afterEach(async () => {
    // Clean up temporary directory
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  describe('initialize', () => {
    it('should create the directory structure', async () => {
      const dirs = ['.klines', '.klines/insights', '.klines/promoted', '.klines/archived'];

      for (const dir of dirs) {
        const stat = await fs.stat(path.join(tempDir, dir));
        expect(stat.isDirectory()).toBe(true);
      }
    });

    it('should create an empty index file', async () => {
      const index = await store.loadIndex();
      expect(index.version).toBe(1);
      expect(index.klines).toEqual([]);
      expect(index.total_runs).toBe(0);
    });

    it('should not overwrite existing index', async () => {
      // Create a K-line first
      await store.createKLine({
        created_by: 'test-agent',
        tags: ['test'],
        content: 'Test insight',
      });

      // Re-initialize
      await store.initialize();

      // K-line should still exist
      const index = await store.loadIndex();
      expect(index.klines.length).toBe(1);
    });
  });

  describe('createKLine', () => {
    it('should create a K-line file and update index', async () => {
      const options: CreateKLineOptions = {
        created_by: 'test-agent',
        tags: ['auth', 'tokens'],
        concepts: ['jwt', 'refresh'],
        content: 'Always validate token expiry before making requests.',
        active_agents: ['security-review'],
      };

      const kline = await store.createKLine(options);

      // Check K-line properties
      expect(kline.id).toMatch(/^always-validate-token-/);
      expect(kline.created_by).toBe('test-agent');
      expect(kline.tags).toEqual(['auth', 'tokens']);
      expect(kline.concepts).toEqual(['jwt', 'refresh']);
      expect(kline.content).toBe(options.content);
      expect(kline.activation_count).toBe(0);
      expect(kline.success_score).toBe(0);
      expect(kline.last_activated).toBeNull();

      // Check index was updated
      const index = await store.loadIndex();
      expect(index.klines.length).toBe(1);
      expect(index.klines[0].id).toBe(kline.id);
      expect(index.klines[0].tags).toEqual(['auth', 'tokens']);
    });

    it('should handle missing optional fields', async () => {
      const kline = await store.createKLine({
        created_by: 'test-agent',
        tags: ['minimal'],
        content: 'Minimal K-line',
      });

      expect(kline.active_agents).toEqual([]);
      expect(kline.concepts).toEqual([]);
    });
  });

  describe('readKLine', () => {
    it('should read an existing K-line', async () => {
      const created = await store.createKLine({
        created_by: 'test-agent',
        tags: ['test'],
        content: 'Test content',
      });

      const read = await store.readKLine(created.id);
      expect(read).not.toBeNull();
      expect(read!.id).toBe(created.id);
      expect(read!.content).toBe('Test content');
    });

    it('should return null for non-existent K-line', async () => {
      const result = await store.readKLine('non-existent-id');
      expect(result).toBeNull();
    });
  });

  describe('readKLines', () => {
    it('should read multiple K-lines', async () => {
      const k1 = await store.createKLine({
        created_by: 'test',
        tags: ['a'],
        content: 'First',
      });
      const k2 = await store.createKLine({
        created_by: 'test',
        tags: ['b'],
        content: 'Second',
      });

      const results = await store.readKLines([k1.id, k2.id, 'non-existent']);

      expect(results.size).toBe(2);
      expect(results.get(k1.id)?.content).toBe('First');
      expect(results.get(k2.id)?.content).toBe('Second');
    });
  });

  describe('updateKLine', () => {
    it('should increment activation count', async () => {
      const kline = await store.createKLine({
        created_by: 'test',
        tags: ['test'],
        content: 'Test',
      });

      const updated = await store.updateKLine(kline.id, {
        incrementActivation: true,
      });

      expect(updated!.activation_count).toBe(1);
      expect(updated!.last_activated).not.toBeNull();

      // Check index was updated
      const index = await store.loadIndex();
      expect(index.klines[0].activation_count).toBe(1);
    });

    it('should update success score with exponential moving average', async () => {
      const kline = await store.createKLine({
        created_by: 'test',
        tags: ['test'],
        content: 'Test',
      });

      // First update: 0.0 * 0.8 + 1.0 * 0.2 = 0.2
      let updated = await store.updateKLine(kline.id, {
        iterationQuality: 1.0,
      });
      expect(updated!.success_score).toBeCloseTo(0.2);

      // Second update: 0.2 * 0.8 + 1.0 * 0.2 = 0.36
      updated = await store.updateKLine(kline.id, {
        iterationQuality: 1.0,
      });
      expect(updated!.success_score).toBeCloseTo(0.36);
    });

    it('should return null for non-existent K-line', async () => {
      const result = await store.updateKLine('non-existent', {
        incrementActivation: true,
      });
      expect(result).toBeNull();
    });
  });

  describe('archiveKLine', () => {
    it('should move K-line to archived directory', async () => {
      const kline = await store.createKLine({
        created_by: 'test',
        tags: ['test'],
        content: 'To be archived',
      });

      const result = await store.archiveKLine(kline.id);
      expect(result).toBe(true);

      // Should be removed from index
      const index = await store.loadIndex();
      expect(index.klines.length).toBe(0);

      // Should not be readable anymore
      const read = await store.readKLine(kline.id);
      expect(read).toBeNull();

      // Should exist in archived directory
      const archivedPath = path.join(tempDir, '.klines/archived', `${kline.id}.kline.yaml`);
      const stat = await fs.stat(archivedPath);
      expect(stat.isFile()).toBe(true);
    });

    it('should return false for non-existent K-line', async () => {
      const result = await store.archiveKLine('non-existent');
      expect(result).toBe(false);
    });
  });

  describe('promoteKLine', () => {
    it('should copy K-line to promoted directory', async () => {
      const kline = await store.createKLine({
        created_by: 'test',
        tags: ['important'],
        content: 'High-value insight',
      });

      const result = await store.promoteKLine(kline.id);
      expect(result).toBe(true);

      // Should still exist in original location
      const read = await store.readKLine(kline.id);
      expect(read).not.toBeNull();

      // Should also exist in promoted directory
      const promotedPath = path.join(tempDir, '.klines/promoted', `${kline.id}.kline.yaml`);
      const stat = await fs.stat(promotedPath);
      expect(stat.isFile()).toBe(true);
    });
  });

  describe('listKLines', () => {
    it('should list all K-lines in index', async () => {
      await store.createKLine({ created_by: 'test', tags: ['a'], content: 'A' });
      await store.createKLine({ created_by: 'test', tags: ['b'], content: 'B' });
      await store.createKLine({ created_by: 'test', tags: ['c'], content: 'C' });

      const list = await store.listKLines();
      expect(list.length).toBe(3);
    });
  });

  describe('getKLinesByTags', () => {
    it('should filter K-lines by tags', async () => {
      await store.createKLine({ created_by: 'test', tags: ['auth', 'security'], content: 'A' });
      await store.createKLine({ created_by: 'test', tags: ['api', 'http'], content: 'B' });
      await store.createKLine({ created_by: 'test', tags: ['auth', 'tokens'], content: 'C' });

      const authKlines = await store.getKLinesByTags(['auth']);
      expect(authKlines.length).toBe(2);

      const apiKlines = await store.getKLinesByTags(['api']);
      expect(apiKlines.length).toBe(1);

      const securityOrHttp = await store.getKLinesByTags(['security', 'http']);
      expect(securityOrHttp.length).toBe(2);
    });

    it('should be case-insensitive', async () => {
      await store.createKLine({ created_by: 'test', tags: ['Auth'], content: 'A' });

      const results = await store.getKLinesByTags(['AUTH']);
      expect(results.length).toBe(1);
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

  describe('getPromotableKLines', () => {
    it('should return K-lines meeting promotion criteria', async () => {
      const k1 = await store.createKLine({
        created_by: 'test',
        tags: ['test'],
        content: 'Low activation',
      });

      const k2 = await store.createKLine({
        created_by: 'test',
        tags: ['test'],
        content: 'High activation, low score',
      });

      const k3 = await store.createKLine({
        created_by: 'test',
        tags: ['test'],
        content: 'High activation, high score',
      });

      // Simulate activations and success
      // Need ~10 iterations at 0.9 quality to reach 0.7 score with 0.8 blend factor
      for (let i = 0; i < 10; i++) {
        await store.updateKLine(k2.id, { incrementActivation: true, iterationQuality: 0.3 });
        await store.updateKLine(k3.id, { incrementActivation: true, iterationQuality: 0.9 });
      }

      const promotable = await store.getPromotableKLines(3, 0.7);

      // Only k3 should be promotable
      expect(promotable.length).toBe(1);
      expect(promotable[0].id).toBe(k3.id);
    });
  });
});
