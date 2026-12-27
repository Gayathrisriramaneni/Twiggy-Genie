/**
 * Time-of-day (IST) and city weather contextual suggestions for Genie & the web UI.
 */

export interface MealContext {
  mealPeriod: 'Breakfast' | 'Lunch' | 'Chai & Snacks' | 'Dinner' | 'Late Night';
  istTime: string;
  city: string;
  weatherLabel: string;
  weatherCondition: string;
  suggestionHeadline: string;
  prompts: string[];
}

const CITY_WEATHER: Record<string, { tempC: number; condition: string }> = {
  Bengaluru: { tempC: 22, condition: 'Light drizzle' },
  Mumbai: { tempC: 28, condition: 'Humid coastal breeze' },
  Delhi: { tempC: 16, condition: 'Crisp winter evening' },
  Hyderabad: { tempC: 24, condition: 'Pleasant & clear' },
  Chennai: { tempC: 27, condition: 'Warm sea breeze' },
  Pune: { tempC: 21, condition: 'Cool & breezy' }
};

export function getMealContext(city = 'Bengaluru'): MealContext {
  const now = new Date();
  const istStr = now.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
  const istHour = Number(
    now.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      hour12: false
    })
  );

  let mealPeriod: MealContext['mealPeriod'] = 'Dinner';
  if (istHour >= 5 && istHour < 11) mealPeriod = 'Breakfast';
  else if (istHour >= 11 && istHour < 16) mealPeriod = 'Lunch';
  else if (istHour >= 16 && istHour < 19) mealPeriod = 'Chai & Snacks';
  else if (istHour >= 19 && istHour < 23) mealPeriod = 'Dinner';
  else mealPeriod = 'Late Night';

  const weather = CITY_WEATHER[city] || { tempC: 24, condition: 'Clear' };
  const weatherLabel = `${weather.tempC}°C · ${weather.condition}`;

  let suggestionHeadline = `Cozy ${mealPeriod.toLowerCase()} picks in ${city}`;
  if (weather.condition.toLowerCase().includes('drizzle')) {
    suggestionHeadline = `Rainy-day hot & spicy picks for ${mealPeriod.toLowerCase()} in ${city}`;
  } else if (weather.tempC <= 18) {
    suggestionHeadline = `Warm comfort bowls for a crisp ${city} ${mealPeriod.toLowerCase()}`;
  } else if (mealPeriod === 'Late Night') {
    suggestionHeadline = `Fast late-night cravings arriving under 40 mins in ${city}`;
  }

  const promptsByPeriod: Record<MealContext['mealPeriod'], string[]> = {
    Breakfast: [
      `Quick South Indian breakfast in ${city} under ₹250`,
      `Bhai subah ke liye kuch light veg ₹250 ke andar order kar do`,
      `High-rated cafe breakfast near me, no peanuts`
    ],
    Lunch: [
      `Order a filling spicy lunch under ₹300 that arrives fast`,
      `Bhai lunch ke liye biryani ya thali dikhao ₹350 ke andar`,
      `Healthy veg meal under ₹400 in ${city}`
    ],
    'Chai & Snacks': [
      `Hot crispy snacks under ₹250 for this weather`,
      `Bhai shaam ki chai ke sath kuch chatpata order kar do`,
      `Quick Fast Food under ₹300 in ${city}`
    ],
    Dinner: [
      `Order something spicy under ₹300 that arrives in 30 minutes, no peanuts`,
      `Bhai dinner ke liye kuch spicy veg ₹350 ke andar order kar do, peanut nahi`,
      `Find a top-rated dinner in ${city} within my budget`
    ],
    'Late Night': [
      `Late-night spicy comfort food under ₹350, fast delivery`,
      `Bhai raat ko bhook lagi hai, ₹300 ke andar kuch spicy bhej do`,
      `Check which restaurants are still open in ${city}`
    ]
  };

  return {
    mealPeriod,
    istTime: istStr,
    city,
    weatherLabel,
    weatherCondition: weather.condition,
    suggestionHeadline,
    prompts: promptsByPeriod[mealPeriod]
  };
}
