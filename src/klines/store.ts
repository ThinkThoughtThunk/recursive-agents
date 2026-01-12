/**
 * K-line Store
 *
 * Handles all K-line file operations: create, read, update, delete.
 * K-lines are stored as YAML files in the .klines/insights/ directory.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as YAML from 'yaml';
import type {
  KLine,
  KLineIndex,
  KLineIndexEntry,
  CreateKLineOptions,
  UpdateKLineOptions,
  PruningConfig,
} from '../types/kline.js';
import { KLINE_DEFAULTS } from '../types/kline.js';

/**
 * Directory structure for K-lines
 */
const KLINE_DIRS = {
  root: '.klines',
  insights: '.klines/insights',
  promoted: '.klines/promoted',
  archived: '.klines/archived',
} as const;

const INDEX_FILE = '.klines/index.yaml';

/**
 * Generate a unique K-line ID
 */
function generateKLineId(prefix: string): string {
  const timestamp = new Date().toISOString().split('T')[0];
  const random = Math.random().toString(36).substring(2, 8);
  const sanitizedPrefix = prefix
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .substring(0, 30);
  return `${sanitizedPrefix}-${timestamp}-${random}`;
}

/**
 * Get the current ISO timestamp
 */
function nowISO(): string {
  return new Date().toISOString();
}

/**
 * K-line Store class for managing K-line persistence
 */
export class KLineStore {
  private basePath: string;

  constructor(basePath: string) {
    this.basePath = basePath;
  }

  /**
   * Get the full path to a K-line directory
   */
  private getDir(dir: keyof typeof KLINE_DIRS): string {
    return path.join(this.basePath, KLINE_DIRS[dir]);
  }

  /**
   * Get the full path to the index file
   */
  private getIndexPath(): string {
    return path.join(this.basePath, INDEX_FILE);
  }

  /**
   * Initialize the K-line directory structure
   */
  async initialize(): Promise<void> {
    // Create all directories
    for (const dir of Object.values(KLINE_DIRS)) {
      await fs.mkdir(path.join(this.basePath, dir), { recursive: true });
    }

    // Create index file if it doesn't exist
    const indexPath = this.getIndexPath();
    try {
      await fs.access(indexPath);
    } catch {
      const initialIndex: KLineIndex = {
        version: KLINE_DEFAULTS.indexVersion,
        last_updated: nowISO(),
        total_runs: 0,
        klines: [],
        pruning: { ...KLINE_DEFAULTS.pruning },
      };
      await this.saveIndex(initialIndex);
    }
  }

  /**
   * Load the K-line index
   */
  async loadIndex(): Promise<KLineIndex> {
    const indexPath = this.getIndexPath();
    try {
      const content = await fs.readFile(indexPath, 'utf-8');
      return YAML.parse(content) as KLineIndex;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        // Return empty index if file doesn't exist
        return {
          version: KLINE_DEFAULTS.indexVersion,
          last_updated: nowISO(),
          total_runs: 0,
          klines: [],
          pruning: { ...KLINE_DEFAULTS.pruning },
        };
      }
      throw error;
    }
  }

  /**
   * Save the K-line index
   */
  async saveIndex(index: KLineIndex): Promise<void> {
    const indexPath = this.getIndexPath();
    index.last_updated = nowISO();
    const content = YAML.stringify(index, { indent: 2 });
    await fs.writeFile(indexPath, content, 'utf-8');
  }

  /**
   * Create a new K-line
   */
  async createKLine(options: CreateKLineOptions): Promise<KLine> {
    // Generate ID from first few words of content
    const prefix = options.content
      .split(/\s+/)
      .slice(0, 3)
      .join('-');
    const id = generateKLineId(prefix);

    const kline: KLine = {
      id,
      created: nowISO(),
      created_by: options.created_by,
      activation_count: 0,
      success_score: 0.0,
      last_activated: null,
      active_agents: options.active_agents ?? [],
      tags: options.tags,
      concepts: options.concepts ?? [],
      content: options.content,
    };

    // Write the K-line file
    const filename = `${id}.kline.yaml`;
    const filepath = path.join(this.getDir('insights'), filename);
    const content = YAML.stringify(kline, { indent: 2 });
    await fs.writeFile(filepath, content, 'utf-8');

    // Update the index
    const index = await this.loadIndex();
    const entry: KLineIndexEntry = {
      id: kline.id,
      path: `insights/${filename}`,
      tags: kline.tags,
      success_score: kline.success_score,
      activation_count: kline.activation_count,
    };
    index.klines.push(entry);
    await this.saveIndex(index);

    return kline;
  }

  /**
   * Read a K-line by ID
   */
  async readKLine(id: string): Promise<KLine | null> {
    const index = await this.loadIndex();
    const entry = index.klines.find((k) => k.id === id);
    if (!entry) {
      return null;
    }

    const filepath = path.join(this.basePath, KLINE_DIRS.root, entry.path);
    try {
      const content = await fs.readFile(filepath, 'utf-8');
      return YAML.parse(content) as KLine;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  /**
   * Read multiple K-lines by their IDs
   */
  async readKLines(ids: string[]): Promise<Map<string, KLine>> {
    const results = new Map<string, KLine>();
    const readPromises = ids.map(async (id) => {
      const kline = await this.readKLine(id);
      if (kline) {
        results.set(id, kline);
      }
    });
    await Promise.all(readPromises);
    return results;
  }

  /**
   * Update a K-line
   */
  async updateKLine(id: string, options: UpdateKLineOptions): Promise<KLine | null> {
    const kline = await this.readKLine(id);
    if (!kline) {
      return null;
    }

    // Apply updates
    if (options.incrementActivation) {
      kline.activation_count += 1;
    }

    if (options.iterationQuality !== undefined) {
      // Exponential moving average for success score
      const blendFactor = KLINE_DEFAULTS.successScoreBlendFactor;
      kline.success_score =
        blendFactor * kline.success_score + (1 - blendFactor) * options.iterationQuality;
    }

    if (options.lastActivated !== undefined) {
      kline.last_activated = options.lastActivated;
    } else if (options.incrementActivation) {
      kline.last_activated = nowISO();
    }

    // Write updated K-line
    const index = await this.loadIndex();
    const entry = index.klines.find((k) => k.id === id);
    if (!entry) {
      return null;
    }

    const filepath = path.join(this.basePath, KLINE_DIRS.root, entry.path);
    const content = YAML.stringify(kline, { indent: 2 });
    await fs.writeFile(filepath, content, 'utf-8');

    // Update index entry
    entry.success_score = kline.success_score;
    entry.activation_count = kline.activation_count;
    await this.saveIndex(index);

    return kline;
  }

  /**
   * Delete a K-line (move to archived)
   */
  async archiveKLine(id: string): Promise<boolean> {
    const index = await this.loadIndex();
    const entryIndex = index.klines.findIndex((k) => k.id === id);
    if (entryIndex === -1) {
      return false;
    }

    const entry = index.klines[entryIndex];
    const sourcePath = path.join(this.basePath, KLINE_DIRS.root, entry.path);
    const filename = path.basename(entry.path);
    const destPath = path.join(this.getDir('archived'), filename);

    try {
      await fs.rename(sourcePath, destPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        // File already gone, just remove from index
      } else {
        throw error;
      }
    }

    // Remove from index
    index.klines.splice(entryIndex, 1);
    await this.saveIndex(index);

    return true;
  }

  /**
   * Permanently delete an archived K-line
   */
  async deleteArchived(id: string): Promise<boolean> {
    const filename = `${id}.kline.yaml`;
    const filepath = path.join(this.getDir('archived'), filename);

    try {
      await fs.unlink(filepath);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return false;
      }
      throw error;
    }
  }

  /**
   * Promote a high-value K-line
   */
  async promoteKLine(id: string): Promise<boolean> {
    const kline = await this.readKLine(id);
    if (!kline) {
      return false;
    }

    const index = await this.loadIndex();
    const entry = index.klines.find((k) => k.id === id);
    if (!entry) {
      return false;
    }

    // Copy to promoted directory
    const filename = path.basename(entry.path);
    const destPath = path.join(this.getDir('promoted'), filename);
    const content = YAML.stringify(kline, { indent: 2 });
    await fs.writeFile(destPath, content, 'utf-8');

    return true;
  }

  /**
   * Get all K-lines that should be pruned based on config
   */
  async getKLinesToPrune(currentRun: number): Promise<KLineIndexEntry[]> {
    const index = await this.loadIndex();
    const config = index.pruning;

    const toPrune: KLineIndexEntry[] = [];

    for (const entry of index.klines) {
      const kline = await this.readKLine(entry.id);
      if (!kline) {
        continue;
      }

      // Check pruning conditions
      const inactiveRuns = kline.last_activated
        ? currentRun - this.estimateRunFromTimestamp(kline.last_activated, index)
        : currentRun;

      const shouldPrune =
        inactiveRuns >= config.max_inactive_runs ||
        (entry.success_score < config.min_success_score && entry.activation_count > 5) ||
        (entry.activation_count >= config.max_activations_without_success &&
          entry.success_score < 0.3);

      if (shouldPrune) {
        toPrune.push(entry);
      }
    }

    return toPrune;
  }

  /**
   * Estimate which run a timestamp corresponds to (rough approximation)
   */
  private estimateRunFromTimestamp(timestamp: string, index: KLineIndex): number {
    // This is a rough estimate; in practice we'd track run numbers explicitly
    const then = new Date(timestamp).getTime();
    const now = Date.now();
    const daysSince = (now - then) / (1000 * 60 * 60 * 24);
    // Assume roughly 1 run per day as a baseline
    return Math.max(0, index.total_runs - Math.floor(daysSince));
  }

  /**
   * Get K-lines eligible for promotion
   */
  async getPromotableKLines(
    minActivations: number = 3,
    minSuccessScore: number = 0.7
  ): Promise<KLineIndexEntry[]> {
    const index = await this.loadIndex();
    return index.klines.filter(
      (k) => k.activation_count >= minActivations && k.success_score >= minSuccessScore
    );
  }

  /**
   * Increment the total run count
   */
  async incrementRunCount(): Promise<number> {
    const index = await this.loadIndex();
    index.total_runs += 1;
    await this.saveIndex(index);
    return index.total_runs;
  }

  /**
   * List all K-lines in the index
   */
  async listKLines(): Promise<KLineIndexEntry[]> {
    const index = await this.loadIndex();
    return index.klines;
  }

  /**
   * Get K-lines matching specific tags
   */
  async getKLinesByTags(tags: string[]): Promise<KLineIndexEntry[]> {
    const index = await this.loadIndex();
    const tagSet = new Set(tags.map((t) => t.toLowerCase()));

    return index.klines.filter((entry) =>
      entry.tags.some((t) => tagSet.has(t.toLowerCase()))
    );
  }
}
