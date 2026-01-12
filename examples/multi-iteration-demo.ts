/**
 * Example: Multi-iteration demo showing K-line accumulation
 *
 * This demo shows how K-lines accumulate over multiple iterations
 * and how they're activated based on relevance.
 *
 * Run with: npx tsx examples/multi-iteration-demo.ts
 */

import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import {
  KLineStore,
  selectKLinesPhase1,
  createActivationContext,
  type CreateKLineOptions,
} from '../src/index.js';

async function main() {
  console.log('═'.repeat(60));
  console.log('  K-line Accumulation & Activation Demo');
  console.log('═'.repeat(60));

  // Create temp directory
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kline-demo-'));
  console.log(`\nWorking directory: ${tempDir}\n`);

  // Initialize store
  const store = new KLineStore(tempDir);
  await store.initialize();

  // Simulate multiple "runs" creating K-lines
  console.log('─'.repeat(60));
  console.log('Simulating 3 development runs with K-line creation...');
  console.log('─'.repeat(60));

  // Run 1: Auth implementation
  console.log('\n📝 Run 1: Implementing authentication');
  await store.incrementRunCount();

  const kline1 = await store.createKLine({
    created_by: 'sub-agent:auth',
    tags: ['auth', 'jwt', 'tokens', 'security'],
    concepts: ['token refresh', 'authentication flow'],
    content: `When implementing JWT authentication, always implement token refresh
BEFORE the access token expires, not after. Use a buffer of 30 seconds
to account for network latency. This prevents 401 errors during valid sessions.`,
  });
  console.log(`  Created: ${kline1.id}`);

  const kline2 = await store.createKLine({
    created_by: 'sub-agent:auth',
    tags: ['auth', 'validation', 'security'],
    content: `Always validate tokens on both client and server side.
Client-side validation prevents unnecessary API calls.
Server-side validation is the actual security boundary.`,
  });
  console.log(`  Created: ${kline2.id}`);

  // Simulate successful activation
  await store.updateKLine(kline1.id, { incrementActivation: true, iterationQuality: 0.9 });
  await store.updateKLine(kline1.id, { incrementActivation: true, iterationQuality: 0.85 });

  // Run 2: API client implementation
  console.log('\n📝 Run 2: Implementing API client');
  await store.incrementRunCount();

  const kline3 = await store.createKLine({
    created_by: 'sub-agent:api',
    tags: ['api', 'http', 'error-handling', 'retry'],
    content: `For API clients, implement exponential backoff with jitter for retries.
Start with 100ms, double each time, add random jitter up to 25%.
Max out at 30 seconds. This prevents thundering herd on recovery.`,
  });
  console.log(`  Created: ${kline3.id}`);

  const kline4 = await store.createKLine({
    created_by: 'sub-agent:api',
    tags: ['api', 'auth', 'tokens', 'refresh'],
    content: `When an API call returns 401, check if the token needs refresh.
If refresh is in progress, queue the request. If refresh fails,
redirect to login. Never retry 401s with the same token.`,
  });
  console.log(`  Created: ${kline4.id}`);

  // Simulate activations
  await store.updateKLine(kline3.id, { incrementActivation: true, iterationQuality: 0.8 });
  await store.updateKLine(kline4.id, { incrementActivation: true, iterationQuality: 0.9 });
  await store.updateKLine(kline4.id, { incrementActivation: true, iterationQuality: 0.85 });
  await store.updateKLine(kline4.id, { incrementActivation: true, iterationQuality: 0.9 });

  // Run 3: Testing implementation
  console.log('\n📝 Run 3: Adding tests');
  await store.incrementRunCount();

  const kline5 = await store.createKLine({
    created_by: 'sub-agent:testing',
    tags: ['testing', 'mocking', 'api'],
    content: `Mock external APIs at the HTTP layer, not the function layer.
This tests more of your actual code path and catches integration issues.
Use tools like msw or nock for realistic HTTP mocking.`,
  });
  console.log(`  Created: ${kline5.id}`);

  const kline6 = await store.createKLine({
    created_by: 'sub-agent:testing',
    tags: ['testing', 'auth', 'jwt'],
    content: `For auth testing, create a test JWT helper that generates valid
tokens with configurable expiry. This avoids hardcoded tokens
that might expire and break tests.`,
  });
  console.log(`  Created: ${kline6.id}`);

  // Now demonstrate activation scoring
  console.log('\n' + '═'.repeat(60));
  console.log('  Demonstrating K-line Activation');
  console.log('═'.repeat(60));

  const allKlines = await store.listKLines();
  console.log(`\nTotal K-lines in store: ${allKlines.length}\n`);

  // Test different task contexts
  const testTasks = [
    'Fix the token refresh bug in the authentication flow',
    'Add retry logic to the API client',
    'Write integration tests for the login endpoint',
    'Implement user session management',
  ];

  for (const task of testTasks) {
    console.log('─'.repeat(60));
    console.log(`Task: "${task}"`);
    console.log('─'.repeat(60));

    const context = createActivationContext(task);
    console.log(`Keywords: ${context.taskKeywords.join(', ')}`);

    const activation = selectKLinesPhase1(allKlines, task, { maxKLines: 3 });

    console.log(`\nActivated K-lines (${activation.selected.length}/${activation.totalConsidered}):`);

    if (activation.selected.length === 0) {
      console.log('  (No K-lines above threshold)');
    } else {
      for (const scored of activation.selected) {
        console.log(`\n  📌 ${scored.kline.id.substring(0, 40)}...`);
        console.log(`     Tags: ${scored.kline.tags.join(', ')}`);
        console.log(`     Score: ${scored.score.toFixed(3)} (tag: ${scored.breakdown.tagMatch.toFixed(3)}, success: ${scored.breakdown.successScore.toFixed(3)})`);

        // Load and show content preview
        const kline = await store.readKLine(scored.kline.id);
        if (kline) {
          const preview = kline.content.split('\n')[0].substring(0, 60);
          console.log(`     Preview: "${preview}..."`);
        }
      }
    }
    console.log();
  }

  // Show promotable K-lines
  console.log('═'.repeat(60));
  console.log('  K-lines Eligible for Promotion');
  console.log('═'.repeat(60));

  const promotable = await store.getPromotableKLines(2, 0.3);
  console.log(`\nK-lines with activation >= 2 and success score >= 0.3:`);

  if (promotable.length === 0) {
    console.log('  (None yet - need more activations)');
  } else {
    for (const entry of promotable) {
      console.log(`\n  ⭐ ${entry.id.substring(0, 40)}...`);
      console.log(`     Activations: ${entry.activation_count}`);
      console.log(`     Success Score: ${entry.success_score.toFixed(3)}`);
    }
  }

  // Show index summary
  console.log('\n' + '═'.repeat(60));
  console.log('  Final Index Summary');
  console.log('═'.repeat(60));

  const index = await store.loadIndex();
  console.log(`\nVersion: ${index.version}`);
  console.log(`Total Runs: ${index.total_runs}`);
  console.log(`K-lines: ${index.klines.length}`);
  console.log(`\nTop K-lines by success score:`);

  const sorted = [...index.klines].sort((a, b) => b.success_score - a.success_score);
  for (const entry of sorted.slice(0, 3)) {
    console.log(`  - ${entry.id.substring(0, 35)}... (score: ${entry.success_score.toFixed(3)}, activations: ${entry.activation_count})`);
  }

  console.log(`\nTemp directory preserved: ${tempDir}`);
  console.log('You can inspect .klines/ to see the YAML files.\n');
}

main().catch(console.error);
