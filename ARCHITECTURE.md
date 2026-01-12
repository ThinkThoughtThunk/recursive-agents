# Recursive Agents with K-lines

A library for LLM coding agents that implements Marvin Minsky's K-line theory to enable continuous, autonomous development with accumulated institutional memory.

## Problem Overview

### The Challenge

Current LLM coding agents operate in isolated sessions. Each interaction starts fresh, losing valuable insights gained during previous problem-solving. When an agent discovers a non-obvious solution, encounters a codebase-specific gotcha, or develops an effective approach to a recurring problem, that knowledge evaporates at session end.

### The Vision

Implement **K-lines (Knowledge lines)** from Minsky's cognitive architecture theory. When an agent solves a problem or has a valuable insight, it creates a K-node—a persistent memory artifact that captures the "mental state" that led to success. Future agents can activate relevant K-nodes, priming themselves with proven approaches and accumulated wisdom.

Combined with **recursive execution** (inspired by the "Ralph" pattern), agents iterate on the same task multiple times. Each iteration benefits from:
1. Code produced by previous iterations
2. K-nodes created and refined across all iterations
3. A coordinator that evaluates progress and guides simplification

### Core Principles

1. **Simplicity Over Complexity**: The system rewards solutions that reduce code while maintaining functionality. K-nodes that correlate with simplification are boosted.

2. **Institutional Memory**: Insights persist beyond individual sessions, building a codebase-specific knowledge base.

3. **Autonomous Operation**: No human intervention required during execution. The coordinator agent manages sub-agents, tracks progress, and decides when tasks are complete.

4. **Refactoring as First-Class**: Each iteration considers whether existing code can be simplified, not just whether new code should be added.

---

## Architecture (V2 - Based on Minsky's Theory)

This architecture more closely aligns with Minsky's original K-line theory, incorporating:
- **K-nodes** vs **K-lines** distinction
- **Level Band Principle** for activation scope
- **K-Recursion Principle** for efficient memory
- **P-pyramid / K-pyramid** parallel hierarchies

### Key Concepts

#### 1. Agents (P-Agents)

**Problem-solving agents** that do actual work. In our LLM context:
- `coordinator` (Level 5) - High-level task decomposition
- `architect` (Level 4) - Architectural decisions, patterns
- `implementer` (Level 3) - Core code implementation
- `refactorer` (Level 3) - Simplification and cleanup
- `debugger` (Level 2) - Bug investigation and fixes
- `tester` (Level 2) - Test writing and validation
- `formatter` (Level 1) - Low-level formatting, linting

Agents form a **P-pyramid** (Problem pyramid) where:
- Higher levels = more abstract goals
- Lower levels = more concrete actions
- Information flows UP (lower agents report to higher)

#### 2. K-Nodes

A **K-node** is created when a memorable event occurs (problem solved, insight gained). Each K-node:
- Has an `id` and `content` (the insight itself)
- Is linked to a **goal** (what was being achieved)
- Has a **level** in the hierarchy
- Contains a **K-line** (connections to active agents)

```yaml
# .klines/nodes/auth-token-mutex.knode.yaml
id: auth-token-mutex-2024-01-12
level: 2  # Mid-level (implementation detail)
goal: "Prevent race conditions in token refresh"
created_at: 2024-01-12T14:32:00Z
created_by: debugger

content: |
  Token refresh can fail when multiple concurrent requests trigger
  simultaneous refreshes. Use a mutex to serialize refresh attempts.

kline:
  # Agents that were active when this insight was gained
  attached_agents:
    - implementer
    - debugger

  # Level band: only connect to agents in this range
  level_band:
    min: 1  # Don't go too low (implementation details)
    max: 3  # Don't go too high (architectural decisions)

# Tracks successful activations per attached agent
agent_success:
  implementer: 0.85
  debugger: 0.72

# Activation metrics
activation_count: 12
last_activated: 2024-01-15T10:00:00Z
```

#### 3. K-Lines

A **K-line** is the "wire" that connects a K-node to multiple agents. When a K-node is activated:
1. Its K-line "arouses" all attached agents
2. But only those within the **level band** appropriate to the current goal
3. This recreates a partial mental state conducive to solving similar problems

#### 4. Level Band Principle

**Critical insight**: K-lines should NOT attach to all active agents. They should span only a band of levels:

```
Level 5: [Coordinator]        <- Don't attach here (would impose old goals)
Level 4: [Architect]          <- Upper band limit
Level 3: [Implementer]        <- ✓ Attach here
Level 2: [Debugger/Tester]    <- ✓ Attach here
Level 1: [Low-level details]  <- Lower band limit
Level 0: [Syntax/tokens]      <- Don't attach here (too specific)
```

**Why this matters**:
- Attaching too HIGH would make us "hallucinate that the problem is already solved"
- Attaching too LOW would "conceal the real details of the present problem"

#### 5. K-Recursion Principle

When creating a new K-node, we don't need to attach to ALL active P-agents. We can attach to **currently-active K-nodes**, which themselves link to relevant agents.

This creates efficient memory chains:
```
New K-node → Active K-nodes → Their attached agents → ...
```

---

## File Structure

```
.klines/
├── index.yaml              # Registry of all K-nodes
├── agents.yaml             # Agent definitions and hierarchy levels
├── nodes/                  # K-node files
│   ├── auth-token-mutex.knode.yaml
│   └── api-retry-backoff.knode.yaml
├── promoted/               # High-value K-nodes
└── embeddings.json         # Semantic embeddings cache
```

### agents.yaml

```yaml
# Define the agent hierarchy
levels:
  5: [coordinator]
  4: [architect, planner]
  3: [implementer, refactorer]
  2: [debugger, tester, reviewer]
  1: [formatter, linter]

# Default level band for new K-nodes
default_level_band:
  min: 1
  max: 4

# Agent descriptions for semantic matching
descriptions:
  coordinator: "High-level task decomposition and progress evaluation"
  implementer: "Core feature implementation and coding"
  debugger: "Bug investigation, root cause analysis, fixes"
  refactorer: "Code simplification, cleanup, architecture improvements"
  tester: "Test writing, validation, coverage"
```

### K-node File Format

```yaml
id: string
level: number                    # This K-node's level in hierarchy
goal: string                     # What was being achieved
created_at: string
created_by: string               # Which agent created this

content: string                  # The actual insight

kline:
  attached_agents: string[]      # P-agents aroused by this K-node
  attached_knodes: string[]      # K-nodes aroused (K-recursion)
  level_band:
    min: number
    max: number

# Per-agent success tracking
agent_success: Record<string, number>

# Activation metrics
activation_count: number
last_activated: string | null
```

---

## Activation Algorithm

```python
def activate_knodes(task_description: str, current_agent: str, current_level: int):
    """
    Activate relevant K-nodes for a task, respecting level bands.
    """
    # 1. Get all K-nodes
    all_knodes = load_all_knodes()

    # 2. Filter by level band
    # Only consider K-nodes whose level band includes current_level
    level_filtered = [
        knode for knode in all_knodes
        if knode.level_band.min <= current_level <= knode.level_band.max
    ]

    # 3. Filter by agent attachment
    # Prefer K-nodes that were created with similar agents active
    agent_filtered = [
        knode for knode in level_filtered
        if current_agent in knode.attached_agents
        or has_semantic_overlap(current_agent, knode.attached_agents)
    ]

    # 4. Score by semantic similarity to task
    scored = [
        (knode, semantic_score(task_description, knode.content))
        for knode in agent_filtered
    ]

    # 5. Weight by agent-specific success score
    weighted = [
        (knode, score * knode.agent_success.get(current_agent, 0.5))
        for knode, score in scored
    ]

    # 6. Select top K-nodes
    return select_top_n(weighted, n=5)
```

---

## K-node Creation Algorithm

```python
def create_knode(insight: str, goal: str, active_agents: list, active_knodes: list):
    """
    Create a new K-node following Minsky's principles.
    """
    # 1. Determine level based on creating agent
    creator_level = get_agent_level(active_agents[0])

    # 2. Apply Level Band Principle
    # Don't attach to agents too far above or below
    level_band = {
        'min': max(0, creator_level - 2),
        'max': min(5, creator_level + 1)  # Asymmetric: reach down more than up
    }

    # 3. Filter active agents by level band (Level Band Principle)
    attached_agents = [
        agent for agent in active_agents
        if level_band['min'] <= get_agent_level(agent) <= level_band['max']
    ]

    # 4. Apply K-Recursion Principle
    # Attach to active K-nodes instead of all agents
    attached_knodes = [
        knode.id for knode in active_knodes
        if knode.level >= level_band['min'] and knode.level <= level_band['max']
    ]

    return KNode(
        id=generate_id(insight),
        level=creator_level,
        goal=goal,
        content=insight,
        kline={
            'attached_agents': attached_agents,
            'attached_knodes': attached_knodes,
            'level_band': level_band
        },
        agent_success={agent: 0.5 for agent in attached_agents}
    )
```

---

## Activation Scoring

**Formula**:
```
ACTIVATION_SCORE =
    (0.40 × semantic_similarity) +
    (0.30 × agent_match_score) +
    (0.30 × success_score)
```

**Signals**:

| Signal | Weight | Description |
|--------|--------|-------------|
| Semantic Similarity | 40% | Embedding similarity between task and K-node content |
| Agent Match | 30% | Whether current agent is in K-node's attached_agents |
| Success Score | 30% | Agent-specific historical success correlation |

**Selection**: Top 5 K-nodes with score > 0.4 within the current level band are activated.

---

## Success Score Calculation

Success is measured by iteration quality:

```
iteration_quality =
    (0.30 × simplification_score) +    # Code reduction
    (0.20 × complexity_score) +         # Cyclomatic complexity reduction
    (0.25 × test_score) +               # Tests passing
    (0.25 × progress_score)             # Task completion progress
```

K-node success scores update per-agent via exponential moving average:
```
new_score[agent] = 0.8 × old_score[agent] + 0.2 × iteration_quality
```

---

## K-node Creation: "Aha" Moment Detection

Agents mark insights explicitly:

```markdown
<knode>
goal: What you were trying to achieve
insight: |
  Your insight here. Focus on:
  - The problem you encountered
  - The simple solution you found
  - Why simpler alternatives work
</knode>
```

**Create K-nodes when**:
- Solving a problem after struggling (especially if solution was simpler than expected)
- Discovering a non-obvious gotcha or edge case
- Finding that removing/simplifying code fixed an issue
- Identifying a pattern applicable elsewhere
- Learning codebase-specific conventions

---

## Integration with Coordinator

The coordinator now:
1. Re-plans each iteration and delegates only the sub-goals that need work
2. Declares which **agent** handles each sub-goal (and can introduce new agents)
3. Updates the agent hierarchy when new definitions are provided
4. Activates K-nodes using the hierarchy (level inferred from agents.yaml)
5. Tracks success per agent, not just globally

```typescript
interface AgentDefinition {
  name: string;
  level: number;
  description?: string;
}

interface TaskDecomposition {
  sub_goals: SubGoal[];
  approach: string;
  agents?: AgentDefinition[];
}

interface SubGoal {
  id: string;
  description: string;
  agent: string;           // Which agent type handles this
  dependencies: string[];
}

// When spawning sub-agent:
const activatedKNodes = await activateKNodes(
  subGoal.description,
  subGoal.agent        // Level inferred from hierarchy
);
```

---

## System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                     /recursively "task"                         │
│            (Skill entry point, parses flags)                    │
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                      Iteration Loop                             │
│         (Continues until convergence or max iterations)         │
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Coordinator Agent (Level 5)                  │
│                                                                 │
│  • Loads agents.yaml for hierarchy info                        │
│  • Decomposes task → sub-goals with agent assignments          │
│  • Spawns sub-agents with level-band-filtered K-nodes          │
│  • Monitors progress, propagates new K-nodes                   │
│  • Evaluates: complete? simplify? continue?                    │
│  • Creates architectural K-nodes                               │
└─────────────────────────────────────────────────────────────────┘
                                │
              ┌─────────────────┼─────────────────┐
              ▼                 ▼                 ▼
┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐
│  Implementer     │  │   Debugger       │  │    Tester        │
│   (Level 3)      │  │   (Level 2)      │  │   (Level 2)      │
│                  │  │                  │  │                  │
│ • Receives K-    │  │ • Receives K-    │  │ • Receives K-    │
│   nodes filtered │  │   nodes filtered │  │   nodes filtered │
│   for level 3    │  │   for level 2    │  │   for level 2    │
│ • Works on task  │  │ • Works on task  │  │ • Works on task  │
│ • Creates K-     │  │ • Creates K-     │  │ • Creates K-     │
│   nodes with     │  │   nodes with     │  │   nodes with     │
│   level bands    │  │   level bands    │  │   level bands    │
└──────────────────┘  └──────────────────┘  └──────────────────┘
              │                 │                 │
              └─────────────────┼─────────────────┘
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                      K-node Store                               │
│                      (.klines/)                                 │
│                                                                 │
│  ┌─────────────┐  ┌─────────────────┐  ┌───────────────────┐   │
│  │ index.yaml  │  │ nodes/*.yaml    │  │ promoted/*.yaml   │   │
│  └─────────────┘  └─────────────────┘  └───────────────────┘   │
│                                                                 │
│  • agents.yaml defines hierarchy                               │
│  • Level-band filtered activation                              │
│  • Per-agent success tracking                                  │
│  • K-recursion chains to other K-nodes                         │
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                     End-of-Run Processing                       │
│                                                                 │
│  • Identify promoted K-nodes (high activation + success)       │
│  • Generate summary of key insights                            │
│  • Optionally append to CLAUDE.md / AGENTS.md                  │
│  • Prune stale/unhelpful K-nodes                               │
│  • Output final report to user                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## Skill Invocation

**Command**:
```
/recursively "Implement user authentication with JWT tokens"
```

**Flags**:

| Flag | Default | Description |
|------|---------|-------------|
| `--max-iterations` | 20 | Maximum iteration count |
| `--max-cost` | 50 | Maximum cost in USD (approximate) |
| `--convergence-threshold` | 10 | Lines changed to consider converged |
| `--auto-promote` | false | Auto-append promoted K-nodes to CLAUDE.md |
| `--verbose` | false | Show detailed K-node activation logs |
| `--dry-run` | false | Plan decomposition without executing |

---

## Implementation Status

### Project Structure

```
recursive-agents/
├── ARCHITECTURE.md
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── skill.md                        # Skill documentation
├── bin/
│   └── recursively.js              # CLI entry point
├── examples/
│   ├── mock-run.ts                 # Full mock demo
│   └── multi-iteration-demo.ts     # K-node accumulation demo
├── src/
│   ├── index.ts                    # Main exports
│   ├── types/
│   │   ├── index.ts
│   │   └── kline.ts                # Type definitions (K-node structure)
│   ├── klines/
│   │   ├── index.ts
│   │   └── store.ts                # K-node CRUD + index management
│   ├── scoring/
│   │   ├── index.ts
│   │   ├── activation.ts           # Level-band activation scoring
│   │   └── embeddings.ts           # Semantic embeddings (TF-IDF)
│   ├── skill/
│   │   ├── index.ts
│   │   ├── config.ts               # Argument parsing
│   │   ├── runner.ts               # Main orchestrator
│   │   └── entry.ts                # Skill entry point + CLI
│   ├── coordinator/
│   │   ├── index.ts
│   │   ├── prompts.ts              # Agent prompts with level info
│   │   └── types.ts                # Parsing utilities
│   ├── iteration/
│   │   ├── index.ts
│   │   └── loop.ts                 # Iteration management
│   └── integrations/
│       ├── index.ts
│       ├── git.ts                  # Git change tracking
│       ├── claude-executor.ts      # Claude Code Task tool wrapper
│       └── agents-md.ts            # CLAUDE.md/AGENTS.md integration
└── tests/
```

### Running Examples

```bash
# Full mock run
npm run example

# K-node accumulation demo
npm run example:multi

# CLI dry run
node bin/recursively.js '"Your task" --dry-run'
```

---

## Benefits of V2 Architecture

1. **Simpler mental model**: K-nodes attach to agents, not arbitrary tags
2. **Better recall**: Level bands prevent over/under-generalization
3. **Efficient memory**: K-recursion chains reduce redundancy
4. **Agent-specific learning**: Success tracked per agent type
5. **Hierarchical organization**: Mirrors how LLM agents actually work

---

## References

- Minsky, M. (1980). K-Lines: A Theory of Memory. Cognitive Science, 4(2), 117-133.
- [K-line (artificial intelligence) - Wikipedia](https://en.wikipedia.org/wiki/K-line_(artificial_intelligence))
- [K-Lines: A Theory of Memory - MIT](https://dspace.mit.edu/handle/1721.1/5739)
- [Ralph Wiggum - Autonomous Loops for Claude Code](https://awesomeclaude.ai/ralph-wiggum)
