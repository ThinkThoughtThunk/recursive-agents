#!/usr/bin/env node

/**
 * CLI entry point for the recursively command
 */

import { cli } from '../dist/skill/entry.js';

cli(process.argv.slice(2));
