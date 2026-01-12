/**
 * K-node Store (V2 Architecture)
 *
 * Handles all K-node file operations: create, read, update, delete.
 * K-nodes are stored as YAML files in the .klines/nodes/ directory.
 *
 * V2 changes:
 * - K-nodes instead of K-lines (proper Minsky terminology)
 * - Level bands for activation filtering
 * - Per-agent success tracking
 * - K-recursion support (linking to other K-nodes)
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as YAML from 'yaml';
import type {
  KNode,
  KNodeIndex,
  KNodeIndexEntry,
  CreateKNodeOptions,
  UpdateKNodeOptions,
  AgentHierarchy,
} from '../types/kline.js';
import {
  KNODE_DEFAULTS,
  DEFAULT_AGENT_HIERARCHY,
  getAgentLevel,
  calculateLevelBand,
  filterAgentsByLevelBand,
} from '../types/kline.js';

/**
 * Directory structure for K-nodes
 */
const KNODE_DIRS = {
  root: '.klines',
  nodes: '.klines/nodes',
  promoted: '.klines/promoted',
  archived: '.klines/archived',
} as const;

const INDEX_FILE = '.klines/index.yaml';

/**
 * Generate a unique K-node ID
 */
function generateKNodeId(prefix: string): string {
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
 * K-node Store class for managing K-node persistence (V2)
 */
export class KNodeStore {
  private basePath: string;
  private hierarchy: AgentHierarchy;

  constructor(basePath: string) {
    this.basePath = basePath;
    this.hierarchy = DEFAULT_AGENT_HIERARCHY;
  }

  /**
   * Update hierarchy used for agent level calculations
   */
  setHierarchy(hierarchy: AgentHierarchy): void {
    this.hierarchy = hierarchy;
  }

  /**
   * Get the full path to a directory
   */
  private getDir(dir: keyof typeof KNODE_DIRS): string {
    return path.join(this.basePath, KNODE_DIRS[dir]);
  }

  /**
   * Get the full path to the index file
   */
  private getIndexPath(): string {
    return path.join(this.basePath, INDEX_FILE);
  }

  /**
   * Initialize the K-node directory structure
   */
  async initialize(): Promise<void> {
    // Create all directories
    for (const dir of Object.values(KNODE_DIRS)) {
      await fs.mkdir(path.join(this.basePath, dir), { recursive: true });
    }

    // Create index file if it doesn't exist
    const indexPath = this.getIndexPath();
    try {
      await fs.access(indexPath);
    } catch {
      const initialIndex: KNodeIndex = {
        version: KNODE_DEFAULTS.indexVersion,
        last_updated: nowISO(),
        total_runs: 0,
        knodes: [],
        pruning: { ...KNODE_DEFAULTS.pruning },
      };
      await this.saveIndex(initialIndex);
    }
  }

  /**
   * Load the K-node index
   */
  async loadIndex(): Promise<KNodeIndex> {
    const indexPath = this.getIndexPath();
    try {
      const content = await fs.readFile(indexPath, 'utf-8');
      return YAML.parse(content) as KNodeIndex;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return {
          version: KNODE_DEFAULTS.indexVersion,
          last_updated: nowISO(),
          total_runs: 0,
          knodes: [],
          pruning: { ...KNODE_DEFAULTS.pruning },
        };
      }
      throw error;
    }
  }

  /**
   * Save the K-node index
   */
  async saveIndex(index: KNodeIndex): Promise<void> {
    const indexPath = this.getIndexPath();
    index.last_updated = nowISO();
    const content = YAML.stringify(index, { indent: 2 });
    await fs.writeFile(indexPath, content, 'utf-8');
  }

  /**
   * Create a new K-node
   */
  async createKNode(options: CreateKNodeOptions): Promise<KNode> {
    // Generate ID from goal or first few words of content
    const prefix = options.goal || options.content.split(/\s+/).slice(0, 3).join('-');
    const id = generateKNodeId(prefix);

    // Determine level from creating agent
    const level = getAgentLevel(options.created_by, this.hierarchy);

    // Calculate level band
    const levelBand =
      options.level_band ?? calculateLevelBand(options.created_by, this.hierarchy);

    // Filter active agents by level band
    const attachedAgents = filterAgentsByLevelBand(
      options.active_agents,
      levelBand,
      this.hierarchy
    );

    // Initialize per-agent success scores
    const agentSuccess: Record<string, number> = {};
    for (const agent of attachedAgents) {
      agentSuccess[agent] = KNODE_DEFAULTS.initialSuccessScore;
    }

    const knode: KNode = {
      id,
      level,
      goal: options.goal,
      created_at: nowISO(),
      created_by: options.created_by,
      content: options.content,
      kline: {
        attached_agents: attachedAgents,
        attached_knodes: options.active_knodes ?? [],
        level_band: levelBand,
      },
      agent_success: agentSuccess,
      activation_count: 0,
      last_activated: null,
    };

    // Write the K-node file
    const filename = `${id}.knode.yaml`;
    const filepath = path.join(this.getDir('nodes'), filename);
    const content = YAML.stringify(knode, { indent: 2 });
    await fs.writeFile(filepath, content, 'utf-8');

    // Update the index
    const index = await this.loadIndex();
    const entry: KNodeIndexEntry = {
      id: knode.id,
      path: `nodes/${filename}`,
      level: knode.level,
      attached_agents: knode.kline.attached_agents,
      level_band: knode.kline.level_band,
      agent_success: knode.agent_success,
      activation_count: knode.activation_count,
    };
    index.knodes.push(entry);
    await this.saveIndex(index);

    return knode;
  }

  /**
   * Read a K-node by ID
   */
  async readKNode(id: string): Promise<KNode | null> {
    const index = await this.loadIndex();
    const entry = index.knodes.find((k) => k.id === id);
    if (!entry) {
      return null;
    }

    const filepath = path.join(this.basePath, KNODE_DIRS.root, entry.path);
    try {
      const content = await fs.readFile(filepath, 'utf-8');
      return YAML.parse(content) as KNode;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  /**
   * Read multiple K-nodes by their IDs
   */
  async readKNodes(ids: string[]): Promise<Map<string, KNode>> {
    const results = new Map<string, KNode>();
    const readPromises = ids.map(async (id) => {
      const knode = await this.readKNode(id);
      if (knode) {
        results.set(id, knode);
      }
    });
    await Promise.all(readPromises);
    return results;
  }

  /**
   * Update a K-node
   */
  async updateKNode(id: string, options: UpdateKNodeOptions): Promise<KNode | null> {
    const knode = await this.readKNode(id);
    if (!knode) {
      return null;
    }

    // Apply updates
    if (options.incrementActivation) {
      knode.activation_count += 1;
    }

    if (options.iterationQuality !== undefined && options.forAgent) {
      // Update per-agent success score
      const agent = options.forAgent.toLowerCase();
      const currentScore = knode.agent_success[agent] ?? KNODE_DEFAULTS.initialSuccessScore;
      const blendFactor = KNODE_DEFAULTS.successScoreBlendFactor;
      knode.agent_success[agent] = blendFactor * currentScore + (1 - blendFactor) * options.iterationQuality;
    } else if (options.iterationQuality !== undefined) {
      // Update all agents equally
      const blendFactor = KNODE_DEFAULTS.successScoreBlendFactor;
      for (const agent of Object.keys(knode.agent_success)) {
        knode.agent_success[agent] = blendFactor * knode.agent_success[agent] + (1 - blendFactor) * options.iterationQuality;
      }
    }

    if (options.lastActivated !== undefined) {
      knode.last_activated = options.lastActivated;
    } else if (options.incrementActivation) {
      knode.last_activated = nowISO();
    }

    // Write updated K-node
    const index = await this.loadIndex();
    const entry = index.knodes.find((k) => k.id === id);
    if (!entry) {
      return null;
    }

    const filepath = path.join(this.basePath, KNODE_DIRS.root, entry.path);
    const content = YAML.stringify(knode, { indent: 2 });
    await fs.writeFile(filepath, content, 'utf-8');

    // Update index entry
    entry.agent_success = knode.agent_success;
    entry.activation_count = knode.activation_count;
    await this.saveIndex(index);

    return knode;
  }

  /**
   * Archive a K-node (move to archived directory)
   */
  async archiveKNode(id: string): Promise<boolean> {
    const index = await this.loadIndex();
    const entryIndex = index.knodes.findIndex((k) => k.id === id);
    if (entryIndex === -1) {
      return false;
    }

    const entry = index.knodes[entryIndex];
    const sourcePath = path.join(this.basePath, KNODE_DIRS.root, entry.path);
    const filename = path.basename(entry.path);
    const destPath = path.join(this.getDir('archived'), filename);

    try {
      await fs.rename(sourcePath, destPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        // File already gone
      } else {
        throw error;
      }
    }

    // Remove from index
    index.knodes.splice(entryIndex, 1);
    await this.saveIndex(index);

    return true;
  }

  /**
   * Permanently delete an archived K-node
   */
  async deleteArchived(id: string): Promise<boolean> {
    const filename = `${id}.knode.yaml`;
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
   * Promote a high-value K-node
   */
  async promoteKNode(id: string): Promise<boolean> {
    const knode = await this.readKNode(id);
    if (!knode) {
      return false;
    }

    const index = await this.loadIndex();
    const entry = index.knodes.find((k) => k.id === id);
    if (!entry) {
      return false;
    }

    // Copy to promoted directory
    const filename = path.basename(entry.path);
    const destPath = path.join(this.getDir('promoted'), filename);
    const content = YAML.stringify(knode, { indent: 2 });
    await fs.writeFile(destPath, content, 'utf-8');

    return true;
  }

  /**
   * Get K-nodes eligible for promotion
   */
  async getPromotableKNodes(
    minActivations: number = 3,
    minAvgSuccessScore: number = 0.7
  ): Promise<KNodeIndexEntry[]> {
    const index = await this.loadIndex();

    return index.knodes.filter((k) => {
      if (k.activation_count < minActivations) {
        return false;
      }

      // Calculate average success score
      const scores = Object.values(k.agent_success);
      const avgScore = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;

      return avgScore >= minAvgSuccessScore;
    });
  }

  /**
   * Get K-nodes that should be pruned
   */
  async getKNodesToPrune(currentRun: number): Promise<KNodeIndexEntry[]> {
    const index = await this.loadIndex();
    const config = index.pruning;
    const toPrune: KNodeIndexEntry[] = [];

    for (const entry of index.knodes) {
      const knode = await this.readKNode(entry.id);
      if (!knode) {
        continue;
      }

      // Calculate average success score
      const scores = Object.values(entry.agent_success);
      const avgScore = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;

      // Check pruning conditions
      const inactiveRuns = knode.last_activated
        ? currentRun - this.estimateRunFromTimestamp(knode.last_activated, index)
        : currentRun;

      const shouldPrune =
        inactiveRuns >= config.max_inactive_runs ||
        (avgScore < config.min_success_score && entry.activation_count > 5) ||
        (entry.activation_count >= config.max_activations_without_success && avgScore < 0.3);

      if (shouldPrune) {
        toPrune.push(entry);
      }
    }

    return toPrune;
  }

  /**
   * Estimate which run a timestamp corresponds to
   */
  private estimateRunFromTimestamp(timestamp: string, index: KNodeIndex): number {
    const then = new Date(timestamp).getTime();
    const now = Date.now();
    const daysSince = (now - then) / (1000 * 60 * 60 * 24);
    return Math.max(0, index.total_runs - Math.floor(daysSince));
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
   * List all K-nodes in the index
   */
  async listKNodes(): Promise<KNodeIndexEntry[]> {
    const index = await this.loadIndex();
    return index.knodes;
  }

  /**
   * Get K-nodes by attached agent
   */
  async getKNodesByAgent(agent: string): Promise<KNodeIndexEntry[]> {
    const index = await this.loadIndex();
    const agentLower = agent.toLowerCase();

    return index.knodes.filter((entry) =>
      entry.attached_agents.map((a) => a.toLowerCase()).includes(agentLower)
    );
  }

  /**
   * Get K-nodes within a level band
   */
  async getKNodesInLevelBand(currentLevel: number): Promise<KNodeIndexEntry[]> {
    const index = await this.loadIndex();

    return index.knodes.filter((entry) =>
      currentLevel >= entry.level_band.min && currentLevel <= entry.level_band.max
    );
  }
}
