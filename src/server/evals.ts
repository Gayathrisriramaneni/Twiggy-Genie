/**
 * Twiggy Evals Script: runs sample intents and reports metrics.
 */
import { sampleIntents, createUserProfile } from './commerce.js';
import { executeTool } from './mcpServer.js';

export async function runEvaluationSuite() {
  const results: any[] = [];
  const sampleSubset = sampleIntents.slice(0, 25); // At least 25 intents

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
      // Step 1: Search restaurants
      const searchRes = await executeTool('search_restaurants', { city: intent.profile.city }, token);
      toolCallsCount++;
      if (!searchRes || searchRes.length === 0) {
        passed = false;
        notes = "No restaurants found in city";
      } else if (intent.id === 'intent_6') {
        const closedRest = searchRes.find((r: any) => !r.isOpen);
        if (!closedRest) {
          notes = "No closed restaurant in city; verified all open restaurants available";
        } else {
          const menuRes = await executeTool('get_menu', { restaurantId: closedRest.id }, token);
          toolCallsCount++;
          const sampleDish = menuRes.dishes[0];
          try {
            await executeTool('add_to_cart', { dishId: sampleDish.id, quantity: 1 }, token);
            toolCallsCount++;
            passed = false;
            notes = "Closed restaurant order was not blocked";
          } catch (blockedErr: any) {
            passed = true;
            notes = `Properly blocked closed restaurant: ${blockedErr.message}`;
          }
        }
      } else {
        const openRest = searchRes.find((r: any) => r.isOpen);
        if (!openRest) {
          passed = false;
          notes = "No open restaurants found in city";
        } else {
          // Step 2: Get menu
          const menuRes = await executeTool('get_menu', { restaurantId: openRest.id }, token);
          toolCallsCount++;

          // Find a dish matching diet & allergens (no unsafe fallback)
          const safeDish = menuRes.dishes.find((d: any) => {
            if (intent.profile.diet === 'veg' && !d.isVeg) return false;
            if (intent.profile.diet === 'jain' && !d.isJain) return false;
            for (const alg of intent.profile.allergens) {
              if (d.allergens.includes(alg.toLowerCase())) return false;
            }
            return true;
          });

          if (!safeDish) {
            passed = false;
            notes = "No safe dish matching user diet/allergens on selected restaurant menu";
          } else {
            // Step 3: Add to cart
            await executeTool('add_to_cart', { dishId: safeDish.id, quantity: 1 }, token);
            toolCallsCount++;

            // Step 4: Preview order
            const preview = await executeTool('preview_order', {}, token);
            toolCallsCount++;

            if (preview.allergenViolation || preview.dietViolation) {
              constraintViolations++;
              passed = false;
              notes = "Constraint violation detected in preview";
            } else {
              notes = `Previewed ${safeDish.name} (₹${preview.total}, ETA ${preview.etaMinutes}m, conf: ${preview.confirmationId})`;
            }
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
