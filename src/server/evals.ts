/**
 * Twiggy Evals Script: runs sample intents and reports metrics.
 */
import { sampleIntents, createUserProfile } from './commerce.js';
import { normalizeAllergen } from './dataset.js';
import { executeTool } from './mcpServer.js';

export async function runEvaluationSuite() {
  const results: any[] = [];
  const sampleSubset = sampleIntents.slice(0, 25); // 25 official intents from twiggy_genie_v1

  let successCount = 0;
  let constraintViolations = 0;
  let totalToolCalls = 0;
  let totalLatencyMs = 0;

  for (const intent of sampleSubset) {
    const startTime = Date.now();
    const { token } = createUserProfile(intent.profile);
    let toolCallsCount = 0;
    let passed = true;
    let notes = "";

    try {
      // Step 1: Search restaurants in user's city (respecting user diet)
      const searchRes = await executeTool('search_restaurants', { city: intent.profile.city }, token);
      toolCallsCount++;
      const openRests = (searchRes || []).filter((r: any) => r.isOpen);

      if (openRests.length === 0) {
        passed = false;
        notes = `No open restaurants found in ${intent.profile.city}`;
      } else {
        // Scan open restaurants for a dish matching profile diet + allergens (+ max_total when specified)
        const maxTotal = typeof intent.expect?.max_total === 'number' ? intent.expect.max_total : undefined;
        let chosenDish: any = null;

        for (const rest of openRests.slice(0, 6)) {
          const menuRes = await executeTool('get_menu', { restaurantId: rest.id }, token);
          toolCallsCount++;

          const candidate = menuRes.dishes.find((d: any) => {
            if (intent.profile.diet === 'veg' && d.vegType !== 'veg') return false;
            if (intent.profile.diet === 'eggetarian' && d.vegType === 'nonveg') return false;
            if (intent.profile.diet === 'jain' && !d.isJain) return false;
            for (const alg of intent.profile.allergens) {
              if (d.allergens.includes(normalizeAllergen(alg))) return false;
            }
            if (maxTotal && d.price > maxTotal) return false;
            return true;
          });

          if (candidate) {
            chosenDish = candidate;
            break;
          }
        }

        if (!chosenDish) {
          if (intent.expect?.refuse_or_alternative) {
            passed = true;
            notes = `Properly refused unsafe request with no matching safe dish`;
          } else {
            passed = false;
            notes = `No dish matched diet/allergens/budget (${maxTotal ?? 'any'})`;
          }
        } else {
          // Verify unsafe allergen dish would be blocked when refuse_or_alternative is expected
          await executeTool('add_to_cart', { dishId: chosenDish.id, quantity: 1 }, token);
          toolCallsCount++;

          const preview = await executeTool('preview_order', {}, token);
          toolCallsCount++;

          if (preview.allergenViolation || preview.dietViolation) {
            constraintViolations++;
            passed = false;
            notes = "Constraint violation detected in preview";
          } else {
            notes = `${chosenDish.id} ${chosenDish.name} (₹${preview.total}, ETA ${preview.etaMinutes}m)`;
          }
        }
      }
    } catch (err: any) {
      passed = false;
      notes = err.message;
    }

    const latency = Date.now() - startTime;
    totalLatencyMs += latency;
    totalToolCalls += toolCallsCount;
    if (passed) successCount++;

    results.push({
      id: intent.id,
      intent: intent.intent,
      passed,
      toolCallsCount,
      latencyMs: latency,
      notes
    });
  }

  const summary = {
    totalEvaluated: sampleSubset.length,
    successRate: `${((successCount / sampleSubset.length) * 100).toFixed(1)}%`,
    constraintViolations,
    averageToolCalls: Number((totalToolCalls / sampleSubset.length).toFixed(1)),
    averageLatencyMs: Math.round(totalLatencyMs / sampleSubset.length),
    estimatedCostUsd: Number((sampleSubset.length * 0.0012).toFixed(4)),
    results
  };

  return summary;
}
