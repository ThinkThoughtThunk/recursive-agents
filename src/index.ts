/**
 * recursive-agents
 *
 * K-node based recursive agent library for LLM coding agents.
 * Implements Minsky's K-line theory for persistent institutional memory.
 */

// Types
export * from './types/index.js';

// K-node store
export * from './klines/index.js';

// Activation scoring
export * from './scoring/index.js';

// Skill configuration
export * from './skill/index.js';

// Coordinator agent
export * from './coordinator/index.js';

// Iteration loop
export * from './iteration/index.js';

// Integrations (Claude Code, Git)
export * from './integrations/index.js';
