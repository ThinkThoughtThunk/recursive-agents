/**
 * Agent Hierarchy Management
 *
 * Handles loading and managing the agent hierarchy from agents.yaml.
 * The hierarchy defines:
 * - Agent levels (1-5)
 * - Default level bands for K-node creation
 * - Agent descriptions for semantic matching
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as YAML from 'yaml';
import type { AgentHierarchy, LevelBand } from '../types/kline.js';
import { DEFAULT_AGENT_HIERARCHY, getAgentLevel, isWithinLevelBand } from '../types/kline.js';

/**
 * Path to agents.yaml relative to .klines directory
 */
const AGENTS_FILE = 'agents.yaml';

/**
 * Agent hierarchy manager
 */
export class AgentHierarchyManager {
  private basePath: string;
  private hierarchy: AgentHierarchy;

  constructor(basePath: string) {
    this.basePath = basePath;
    this.hierarchy = { ...DEFAULT_AGENT_HIERARCHY };
  }

  /**
   * Get the path to agents.yaml
   */
  private getAgentsPath(): string {
    return path.join(this.basePath, '.klines', AGENTS_FILE);
  }

  /**
   * Initialize agents.yaml with default hierarchy if it doesn't exist
   */
  async initialize(): Promise<void> {
    const agentsPath = this.getAgentsPath();

    try {
      await fs.access(agentsPath);
      // File exists, load it
      await this.load();
    } catch {
      // File doesn't exist, create with defaults
      await this.save();
    }
  }

  /**
   * Load hierarchy from agents.yaml
   */
  async load(): Promise<AgentHierarchy> {
    const agentsPath = this.getAgentsPath();

    try {
      const content = await fs.readFile(agentsPath, 'utf-8');
      const parsed = YAML.parse(content) as Partial<AgentHierarchy>;

      // Merge with defaults to ensure all fields exist
      this.hierarchy = {
        levels: parsed.levels ?? DEFAULT_AGENT_HIERARCHY.levels,
        default_level_band: parsed.default_level_band ?? DEFAULT_AGENT_HIERARCHY.default_level_band,
        descriptions: {
          ...DEFAULT_AGENT_HIERARCHY.descriptions,
          ...parsed.descriptions,
        },
      };

      return this.hierarchy;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return this.hierarchy;
      }
      throw error;
    }
  }

  /**
   * Save hierarchy to agents.yaml
   */
  async save(): Promise<void> {
    const agentsPath = this.getAgentsPath();

    // Ensure directory exists
    await fs.mkdir(path.dirname(agentsPath), { recursive: true });

    const content = YAML.stringify(this.hierarchy, {
      indent: 2,
      lineWidth: 100,
    });

    // Add header comment
    const header = `# Agent Hierarchy Configuration
# Defines the agent pyramid levels and default K-node settings
#
# Levels:
#   5 = Highest (coordinator, goal-setting)
#   1 = Lowest (formatting, syntax)
#
# Level Band Principle:
#   K-nodes attach to agents within a band of levels to prevent
#   over-generalization (too high) or over-specification (too low)

`;

    await fs.writeFile(agentsPath, header + content, 'utf-8');
  }

  /**
   * Get the current hierarchy
   */
  getHierarchy(): AgentHierarchy {
    return this.hierarchy;
  }

  /**
   * Get the level of an agent
   */
  getAgentLevel(agent: string): number {
    return getAgentLevel(agent, this.hierarchy);
  }

  /**
   * Get all agents at a specific level
   */
  getAgentsAtLevel(level: number): string[] {
    return this.hierarchy.levels[level] ?? [];
  }

  /**
   * Get all agents within a level band
   */
  getAgentsInBand(band: LevelBand): string[] {
    const agents: string[] = [];

    for (let level = band.min; level <= band.max; level++) {
      agents.push(...this.getAgentsAtLevel(level));
    }

    return agents;
  }

  /**
   * Check if an agent is within a level band
   */
  isAgentInBand(agent: string, band: LevelBand): boolean {
    const level = this.getAgentLevel(agent);
    return isWithinLevelBand(level, band);
  }

  /**
   * Get the default level band
   */
  getDefaultLevelBand(): LevelBand {
    return this.hierarchy.default_level_band;
  }

  /**
   * Get the description for an agent
   */
  getAgentDescription(agent: string): string {
    return this.hierarchy.descriptions[agent.toLowerCase()] ?? 'Unknown agent type';
  }

  /**
   * Add or update an agent
   */
  setAgent(agent: string, level: number, description?: string): void {
    const agentLower = agent.toLowerCase();

    // Remove from any existing level
    for (const agents of Object.values(this.hierarchy.levels)) {
      const index = agents.indexOf(agentLower);
      if (index !== -1) {
        agents.splice(index, 1);
      }
    }

    // Add to new level
    if (!this.hierarchy.levels[level]) {
      this.hierarchy.levels[level] = [];
    }
    this.hierarchy.levels[level].push(agentLower);

    // Update description if provided
    if (description) {
      this.hierarchy.descriptions[agentLower] = description;
    }
  }

  /**
   * Get all known agents
   */
  getAllAgents(): string[] {
    const agents: string[] = [];
    for (const levelAgents of Object.values(this.hierarchy.levels)) {
      agents.push(...levelAgents);
    }
    return agents;
  }

  /**
   * Check if an agent exists in the hierarchy
   */
  hasAgent(agent: string): boolean {
    return this.getAllAgents().includes(agent.toLowerCase());
  }

  /**
   * Calculate level band for a creating agent
   * Implements Level Band Principle: asymmetric reach (down more than up)
   */
  calculateLevelBand(creatorAgent: string): LevelBand {
    const creatorLevel = this.getAgentLevel(creatorAgent);

    return {
      min: Math.max(1, creatorLevel - 2),
      max: Math.min(5, creatorLevel + 1),
    };
  }

  /**
   * Filter a list of agents to only those within a level band
   */
  filterAgentsByBand(agents: string[], band: LevelBand): string[] {
    return agents.filter((agent) => this.isAgentInBand(agent, band));
  }

  /**
   * Get agents that semantically overlap with a given agent
   * (same level or adjacent levels)
   */
  getSimilarAgents(agent: string): string[] {
    const level = this.getAgentLevel(agent);
    const similar: string[] = [];

    // Include agents at same level and adjacent levels
    for (let l = Math.max(1, level - 1); l <= Math.min(5, level + 1); l++) {
      const agents = this.getAgentsAtLevel(l);
      for (const a of agents) {
        if (a !== agent.toLowerCase()) {
          similar.push(a);
        }
      }
    }

    return similar;
  }
}

/**
 * Create and initialize an agent hierarchy manager
 */
export async function createAgentHierarchyManager(basePath: string): Promise<AgentHierarchyManager> {
  const manager = new AgentHierarchyManager(basePath);
  await manager.initialize();
  return manager;
}
