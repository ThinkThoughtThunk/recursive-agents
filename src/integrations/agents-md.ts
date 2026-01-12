/**
 * CLAUDE.md / AGENTS.md Integration
 *
 * Handles auto-promotion of high-value K-nodes to project documentation files.
 *
 * CLAUDE.md is the Claude Code standard for project context.
 * AGENTS.md is the open-source convention for AI agent context.
 *
 * References:
 * - https://claude.com/blog/using-claude-md-files
 * - https://pnote.eu/notes/agents-md/
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { KNode } from '../types/kline.js';

/**
 * Supported documentation file names in order of preference
 */
export const DOC_FILE_NAMES = ['CLAUDE.md', 'AGENTS.md'] as const;

/**
 * Section header for K-line insights in the documentation file
 */
export const KLINE_SECTION_HEADER = '## K-line Insights';

/**
 * Section description
 */
export const KLINE_SECTION_DESCRIPTION = `
These insights were automatically captured during recursive development sessions.
They represent patterns, gotchas, and solutions discovered while working on this codebase.
`;

/**
 * Find the appropriate documentation file in a project
 */
export async function findDocFile(projectRoot: string): Promise<string | null> {
  for (const name of DOC_FILE_NAMES) {
    const filePath = path.join(projectRoot, name);
    try {
      await fs.access(filePath);
      return filePath;
    } catch {
      // File doesn't exist, try next
    }
  }
  return null;
}

/**
 * Get or create the documentation file path
 * Defaults to CLAUDE.md if neither exists
 */
export async function getOrCreateDocFile(projectRoot: string): Promise<string> {
  const existing = await findDocFile(projectRoot);
  if (existing) {
    return existing;
  }

  // Default to CLAUDE.md
  return path.join(projectRoot, 'CLAUDE.md');
}

/**
 * Format a K-node for inclusion in documentation
 */
export function formatKNodeForDoc(knode: KNode): string {
  const agentStr = knode.created_by ? ` (${knode.created_by})` : '';

  return `### ${knode.id}${agentStr}

**Goal:** ${knode.goal}

${knode.content.trim()}

---
`;
}

/**
 * Format multiple K-nodes as a documentation section
 */
export function formatKNodesSection(knodes: KNode[]): string {
  if (knodes.length === 0) {
    return '';
  }

  let section = `${KLINE_SECTION_HEADER}
${KLINE_SECTION_DESCRIPTION}
`;

  for (const knode of knodes) {
    section += formatKNodeForDoc(knode);
  }

  return section;
}

/**
 * Check if a file already has a K-line section
 */
export function hasKLineSection(content: string): boolean {
  return content.includes(KLINE_SECTION_HEADER);
}

/**
 * Extract the K-line section from file content
 */
export function extractKLineSection(content: string): {
  before: string;
  section: string;
  after: string;
} {
  const headerIndex = content.indexOf(KLINE_SECTION_HEADER);

  if (headerIndex === -1) {
    return { before: content, section: '', after: '' };
  }

  const before = content.substring(0, headerIndex).trimEnd();

  // Find the next ## header after our section, or end of file
  const afterHeader = content.substring(headerIndex + KLINE_SECTION_HEADER.length);
  const nextSectionMatch = afterHeader.match(/\n## [^\n]+/);

  if (nextSectionMatch && nextSectionMatch.index !== undefined) {
    const sectionEnd = headerIndex + KLINE_SECTION_HEADER.length + nextSectionMatch.index;
    return {
      before,
      section: content.substring(headerIndex, sectionEnd),
      after: content.substring(sectionEnd),
    };
  }

  return {
    before,
    section: content.substring(headerIndex),
    after: '',
  };
}

/**
 * Extract existing K-line IDs from a section
 */
export function extractExistingKLineIds(section: string): Set<string> {
  const ids = new Set<string>();
  const headerRegex = /### ([a-z0-9-]+)/gi;

  let match;
  while ((match = headerRegex.exec(section)) !== null) {
    ids.add(match[1]);
  }

  return ids;
}

/**
 * Append promoted K-nodes to the documentation file
 */
export async function appendKNodesToDoc(
  projectRoot: string,
  knodes: KNode[],
  options: {
    createIfMissing?: boolean;
    deduplicateById?: boolean;
  } = {}
): Promise<{
  success: boolean;
  filePath: string;
  knodesAdded: number;
  message: string;
}> {
  const { createIfMissing = true, deduplicateById = true } = options;

  if (knodes.length === 0) {
    return {
      success: true,
      filePath: '',
      knodesAdded: 0,
      message: 'No K-nodes to append',
    };
  }

  // Find or determine file path
  let filePath = await findDocFile(projectRoot);

  if (!filePath) {
    if (!createIfMissing) {
      return {
        success: false,
        filePath: '',
        knodesAdded: 0,
        message: 'No CLAUDE.md or AGENTS.md found and createIfMissing is false',
      };
    }
    filePath = path.join(projectRoot, 'CLAUDE.md');
  }

  // Read existing content
  let existingContent = '';
  try {
    existingContent = await fs.readFile(filePath, 'utf-8');
  } catch {
    // File doesn't exist yet
  }

  // Filter out duplicates if requested
  let knodesToAdd = knodes;
  if (deduplicateById && existingContent) {
    const { section } = extractKLineSection(existingContent);
    const existingIds = extractExistingKLineIds(section);
    knodesToAdd = knodes.filter((k) => !existingIds.has(k.id));

    if (knodesToAdd.length === 0) {
      return {
        success: true,
        filePath,
        knodesAdded: 0,
        message: 'All K-nodes already present in documentation',
      };
    }
  }

  // Build new content
  let newContent: string;

  if (hasKLineSection(existingContent)) {
    // Append to existing section
    const { before, section, after } = extractKLineSection(existingContent);

    // Add new K-nodes to section
    let updatedSection = section.trimEnd() + '\n\n';
    for (const knode of knodesToAdd) {
      updatedSection += formatKNodeForDoc(knode);
    }

    newContent = before + (before ? '\n\n' : '') + updatedSection;
    if (after) {
      newContent += '\n' + after;
    }
  } else {
    // Create new section
    const newSection = formatKNodesSection(knodesToAdd);

    if (existingContent) {
      newContent = existingContent.trimEnd() + '\n\n' + newSection;
    } else {
      // Create new file with header
      newContent = `# Project Context

This file provides context for AI assistants working on this codebase.

${newSection}`;
    }
  }

  // Write file
  await fs.writeFile(filePath, newContent, 'utf-8');

  return {
    success: true,
    filePath,
    knodesAdded: knodesToAdd.length,
    message: `Added ${knodesToAdd.length} K-node(s) to ${path.basename(filePath)}`,
  };
}

/**
 * Read promoted K-lines from documentation file
 */
export async function readKLinesFromDoc(
  projectRoot: string
): Promise<{
  filePath: string | null;
  klineIds: string[];
}> {
  const filePath = await findDocFile(projectRoot);

  if (!filePath) {
    return { filePath: null, klineIds: [] };
  }

  try {
    const content = await fs.readFile(filePath, 'utf-8');
    const { section } = extractKLineSection(content);
    const ids = extractExistingKLineIds(section);

    return {
      filePath,
      klineIds: Array.from(ids),
    };
  } catch {
    return { filePath, klineIds: [] };
  }
}
