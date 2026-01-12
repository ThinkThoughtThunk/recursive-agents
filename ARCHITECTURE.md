# Recursive Agents with K-lines

A library for LLM coding agents that implements Marvin Minsky's K-line theory to enable continuous, autonomous development with accumulated institutional memory.

## Problem Overview

### The Challenge

Current LLM coding agents operate in isolated sessions. Each interaction starts fresh, losing valuable insights gained during previous problem-solving. When an agent discovers a non-obvious solution, encounters a codebase-specific gotcha, or develops an effective approach to a recurring problem, that knowledge evaporates at session end.

### The Vision

Implement **K-lines (Knowledge lines)** from Minsky's cognitive architecture theory. When an agent solves a problem or has a valuable insight, it creates a K-line—a persistent memory artifact that captures the "mental state" that led to success. Future agents can activate relevant K-lines, priming themselves with proven approaches and accumulated wisdom.

Combined with **recursive execution** (inspired by the "Ralph" pattern), agents iterate on the same task multiple times. Each iteration benefits from:
1. Code produced by previous iterations
2. K-lines created and refined across all iterations
3. A coordinator that evaluates progress and guides simplification

### Core Principles

1. **Simplicity Over Complexity**: The system rewards solutions that reduce code while maintaining functionality. K-lines that correlate with simplification are boosted.

2. **Institutional Memory**: Insights persist beyond individual sessions, building a codebase-specific knowledge base.

3. **Autonomous Operation**: No human intervention required during execution. The coordinator agent manages sub-agents, tracks progress, and decides when tasks are complete.

4. **Refactoring as First-Class**: Each iteration considers whether existing code can be simplified, not just whether new code should be added.

---

## Architecture

### K-line File Format

**Format**: YAML with `.kline.yaml` extension

```yaml
# .klines/insights/token-refresh-mutex.kline.yaml
id: token-refresh-mutex-2024-01-11
created: 2024-01-11T14:32:00Z
created_by: sub-agent:auth-specialist

# Metrics for scoring
activation_count: 0
success_score: 0.0
last_activated: null

# What agents/approaches were active
active_agents:
  - "concurrency-analysis"
  - "simplification"

# Semantic relevance markers
tags: ["auth", "tokens", "race-condition", "concurrency", "mutex"]
concepts: ["concurrent requests", "refresh token", "lock pattern"]

# The insight itself - injected into agent context when activated
content: |
  When debugging token refresh issues, check for race conditions first.
  Multiple concurrent requests can invalidate each other's refresh attempts.

  Simple solution: implement a mutex so only one refresh happens at a time,
  other callers await that result. Avoid complex retry queues if a simple
  lock suffices.

  Key files: src/auth/tokenManager.ts
```

### K-line Storage: Centralized

```
project/
├── .klines/
│   ├── index.yaml              # Registry + metadata
│   ├── insights/               # All K-line files
│   │   ├── token-refresh-mutex.kline.yaml
│   │   ├── api-error-handling.kline.yaml
│   │   └── ...
│   ├── promoted/               # High-value K-lines promoted at end-of-run
│   │   └── terminal-command-fix.kline.yaml
│   ├── archived/               # Pruned K-lines (before permanent deletion)
│   └── embeddings.json         # Cached semantic embeddings
```

**Index file structure**:

```yaml
# .klines/index.yaml
version: 1
last_updated: 2024-01-11T15:00:00Z
total_runs: 0

klines:
  - id: token-refresh-mutex-2024-01-11
    path: insights/token-refresh-mutex.kline.yaml
    tags: ["auth", "tokens", "race-condition"]
    success_score: 0.85
    activation_count: 12

  - id: api-error-handling-2024-01-10
    path: insights/api-error-handling.kline.yaml
    tags: ["api", "errors", "resilience"]
    success_score: 0.72
    activation_count: 8

pruning:
  max_inactive_runs: 30
  min_success_score: 0.2
  max_activations_without_success: 10
```

### K-line Activation Scoring

**Formula**:
```
ACTIVATION_SCORE =
    (0.50 × semantic_similarity) +
    (0.30 × tag_match_score) +
    (0.20 × success_score)
```

**Signals**:

| Signal | Weight | Description |
|--------|--------|-------------|
| Semantic Similarity | 50% | Embedding similarity between task and K-line content/concepts |
| Tag Matching | 30% | Jaccard similarity between task keywords and K-line tags |
| Success Score | 20% | Historical correlation with positive outcomes |

**Selection**: Top 5-10 K-lines with score > 0.4 are activated.

### Success Score Calculation

Success is measured by iteration quality:

```
iteration_quality =
    (0.30 × simplification_score) +    # Code reduction
    (0.20 × complexity_score) +         # Cyclomatic complexity reduction
    (0.25 × test_score) +               # Tests passing
    (0.25 × progress_score)             # Task completion progress
```

K-line success scores update via exponential moving average:
```
new_score = 0.8 × old_score + 0.2 × iteration_quality
```

### K-line Creation: "Aha" Moment Detection

Agents mark insights explicitly:

```markdown
<kline>
tags: [relevant, tags, here]
insight: |
  Your insight here. Focus on:
  - The problem you encountered
  - The simple solution you found
  - Why simpler alternatives work
</kline>
```

**Create K-lines when**:
- Solving a problem after struggling (especially if solution was simpler than expected)
- Discovering a non-obvious gotcha or edge case
- Finding that removing/simplifying code fixed an issue
- Identifying a pattern applicable elsewhere
- Learning codebase-specific conventions

### Real-Time K-line Propagation

When a sub-agent creates a K-line:
1. K-line is written to `.klines/insights/`
2. Index is updated
3. Coordinator is notified
4. Relevant K-lines are injected into other active sub-agents

### End-of-Run: Insight Promotion

**Promotion criteria**:
- `activation_count >= 3`
- `success_score >= 0.7`

**Actions**:
1. Copy promoted K-lines to `.klines/promoted/`
2. Generate summary of key insights
3. Optionally append to `AGENTS.md`
4. Prune stale/unhelpful K-lines

### K-line Pruning

**Criteria**:
- Inactive for 30+ runs
- Success score below 0.2
- Activated 10+ times without correlating to success

**Process**:
1. Move to `.klines/archived/`
2. After 5 more runs without reactivation, permanently delete

### Coordinator Agent

**Responsibilities**:
1. **Task Decomposition**: Break user prompt into sub-goals
2. **K-line Management**: Activate relevant K-lines, propagate new ones
3. **Iteration Control**: Track progress, detect convergence, decide completion
4. **Quality Enforcement**: Prioritize simplification over accumulation

**Convergence detection**: < 10 lines changed in last 3 iterations

### System Architecture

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
│                    Coordinator Agent                            │
│                                                                 │
│  • Loads high-value K-lines into own context                   │
│  • Decomposes task → sub-goals                                 │
│  • Spawns sub-agents with relevant K-lines                     │
│  • Monitors progress, propagates new K-lines                   │
│  • Evaluates: complete? simplify? continue?                    │
│  • Creates architectural K-lines                               │
└─────────────────────────────────────────────────────────────────┘
                                │
              ┌─────────────────┼─────────────────┐
              ▼                 ▼                 ▼
┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐
│   Sub-Agent A    │  │   Sub-Agent B    │  │   Sub-Agent C    │
│                  │  │                  │  │                  │
│ • Receives K-    │  │ • Receives K-    │  │ • Receives K-    │
│   lines for its  │  │   lines for its  │  │   lines for its  │
│   sub-goal       │  │   sub-goal       │  │   sub-goal       │
│ • Works on task  │  │ • Works on task  │  │ • Works on task  │
│ • Creates K-     │  │ • Creates K-     │  │ • Creates K-     │
│   lines on       │  │   lines on       │  │   lines on       │
│   insight        │  │   insight        │  │   insight        │
└──────────────────┘  └──────────────────┘  └──────────────────┘
              │                 │                 │
              └─────────────────┼─────────────────┘
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                      K-line Store                               │
│                      (.klines/)                                 │
│                                                                 │
│  ┌─────────────┐  ┌─────────────────┐  ┌───────────────────┐   │
│  │ index.yaml  │  │ insights/*.yaml │  │ promoted/*.yaml   │   │
│  └─────────────┘  └─────────────────┘  └───────────────────┘   │
│                                                                 │
│  • Activation scoring engine (semantic + tags + success)       │
│  • Success score updates after each iteration                  │
│  • Pruning of low-value K-lines                                │
│  • Real-time propagation signals                               │
└─────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                     End-of-Run Processing                       │
│                                                                 │
│  • Identify promoted K-lines (high activation + success)       │
│  • Generate summary of key insights                            │
│  • Optionally append to AGENTS.md                              │
│  • Prune stale/unhelpful K-lines                               │
│  • Output final report to user                                 │
└─────────────────────────────────────────────────────────────────┘
```

### Skill Invocation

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
| `--auto-promote` | false | Auto-append promoted K-lines to AGENTS.md |
| `--verbose` | false | Show detailed K-line activation logs |
| `--dry-run` | false | Plan decomposition without executing |

---

## Implementation Phases

### Phase 1: Core Infrastructure
- K-line file operations (create, read, update, delete)
- Index management
- Basic activation scoring (tag matching only)

### Phase 2: Skill & Iteration Loop
- `/recursively` skill entry point
- Coordinator agent prompt
- Iteration loop with convergence detection
- Sub-agent spawning via Task tool

### Phase 3: Semantic Activation
- Embedding generation for K-lines
- Semantic similarity scoring
- Combined scoring formula

### Phase 4: Success Tracking & Refinement
- Progress measurement between iterations
- Success score updates
- Pruning logic

### Phase 5: End-of-Run & Promotion
- K-line promotion logic
- Summary generation
- AGENTS.md integration

---

## Current Implementation Status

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
│   └── multi-iteration-demo.ts     # K-line accumulation demo
├── src/
│   ├── index.ts                    # Main exports
│   ├── types/
│   │   ├── index.ts
│   │   └── kline.ts                # All type definitions
│   ├── klines/
│   │   ├── index.ts
│   │   └── store.ts                # K-line CRUD + index management
│   ├── scoring/
│   │   ├── index.ts
│   │   └── activation.ts           # Tag-based activation scoring
│   ├── skill/
│   │   ├── index.ts
│   │   ├── config.ts               # Argument parsing
│   │   ├── runner.ts               # Main orchestrator
│   │   └── entry.ts                # Skill entry point + CLI
│   ├── coordinator/
│   │   ├── index.ts
│   │   ├── prompts.ts              # Agent prompts
│   │   └── types.ts                # Parsing utilities
│   ├── iteration/
│   │   ├── index.ts
│   │   └── loop.ts                 # Iteration management
│   └── integrations/
│       ├── index.ts
│       ├── git.ts                  # Git change tracking
│       └── claude-executor.ts      # Claude Code Task tool wrapper
└── tests/
    ├── klines/store.test.ts        # 19 tests
    ├── scoring/activation.test.ts  # 18 tests
    ├── skill/config.test.ts        # 11 tests
    ├── coordinator/types.test.ts   # 16 tests
    └── iteration/loop.test.ts      # 15 tests

Total: 79 passing tests
```

### What's Working

- **K-line Store**: Full CRUD operations, index management, promotion, archival, pruning
- **Activation Scoring**: Tag-based matching with Jaccard similarity, success score weighting
- **Config Parsing**: Full flag support for `/recursively` command
- **Coordinator Prompts**: Task decomposition, sub-agent prompting, progress evaluation
- **Type Parsing**: Extract task decomposition, progress evaluation, K-line insights from agent output
- **Iteration Loop**: State management, convergence detection, quality calculation, summary generation
- **Git Integration**: Change tracking via git diff
- **Claude Code Executor**: TaskToolInvoker interface + simulated fallback
- **CLI**: `node bin/recursively.js` or `npx recursively`
- **Examples**: Mock demos for testing without Claude Code

### Running Examples

```bash
# Full mock run
npm run example

# K-line accumulation demo
npm run example:multi

# CLI dry run
node bin/recursively.js '"Your task" --dry-run'
```

### Next Steps

1. **Semantic Scoring**: Add embedding-based K-line activation (Phase 3)
2. **AGENTS.md Integration**: Auto-append promoted insights (Phase 5)
3. **Claude Code Skill Registration**: Hook into Claude Code's skill system
4. **Real-world Testing**: Run on actual projects to validate K-line effectiveness

---

## References

- Minsky, M. (1980). K-Lines: A Theory of Memory. Cognitive Science, 4(2), 117-133.
- [K-line (artificial intelligence) - Wikipedia](https://en.wikipedia.org/wiki/K-line_(artificial_intelligence))
- [Ralph Wiggum - Autonomous Loops for Claude Code](https://awesomeclaude.ai/ralph-wiggum)
