/**
 * Reproducible CLI evaluation script (M6).
 * Run with: npm run eval
 */
import { runEvaluationSuite } from '../src/server/evals.ts';

async function main() {
  const summary = await runEvaluationSuite();
  console.log('=== Twiggy Genie Evaluation Summary ===');
  console.log(`Intents evaluated:     ${summary.totalEvaluated}`);
  console.log(`Task success rate:     ${summary.successRate}`);
  console.log(`Constraint violations: ${summary.constraintViolations}`);
  console.log(`Average tool calls:    ${summary.averageToolCalls}`);
  console.log(`Average latency:       ${summary.averageLatencyMs} ms`);
  console.log(`Est. LLM cost (USD):   $${summary.estimatedCostUsd}`);

  const failures = summary.results.filter((r: any) => !r.passed);
  if (failures.length > 0) {
    console.log('\nFailures:');
    for (const f of failures) {
      console.log(`- [${f.id}] ${f.intent} -> ${f.notes}`);
    }
    process.exitCode = 1;
  } else {
    console.log('\nAll evaluated intents passed without constraint violations.');
  }
  // Exit cleanly so the order simulator timers do not hold the process open
  process.exit(process.exitCode ?? 0);
}

main().catch((err) => {
  console.error('Evaluation failed:', err);
  process.exit(1);
});
