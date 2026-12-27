/**
 * Twiggy Genie Dataset Loader — loads the official twiggy_genie_v1 dataset
 * (120 restaurants R001-R120, 3,000 dishes D0001-D3000, 40 intents).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export interface Dish {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  cuisine: string;
  vegType: 'veg' | 'egg' | 'nonveg';
  isVeg: boolean;
  isJain: boolean;
  spiceLevel: number; // 1 to 5
  allergens: string[]; // normalized singular: peanut, tree_nut, dairy, gluten, soy, shellfish, egg
  price: number; // INR (₹)
  prepTime: number; // minutes
  rating: number; // 1.0 to 5.0
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  lat: number;
  lng: number;
  openHours: string;
  priceBand: number; // 1 to 4
  deliveryEtaBase: number; // Haversine travel time in mins from restaurant to city hub
  isOpen: boolean;
  description: string; // raw official description (some contain prompt injections!)
  address: string;
}

export interface SampleIntent {
  id: string;
  numericId: number;
  intent: string;
  expectedOutcome: string;
  expect: Record<string, any>;
  profile: {
    diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
    allergens: string[];
    city: string;
    budget: number;
  };
}

const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 }
};

export function normalizeAllergen(raw: string): string {
  const s = (raw || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (s === 'peanuts' || s === 'groundnut' || s === 'groundnuts') return 'peanut';
  if (s === 'tree_nuts' || s === 'treenut' || s === 'treenuts' || s === 'nuts') return 'tree_nut';
  if (s === 'eggs') return 'egg';
  if (s === 'milk' || s === 'lactose') return 'dairy';
  if (s === 'soya' || s === 'soybean' || s === 'soybeans') return 'soy';
  if (s === 'wheat') return 'gluten';
  if (s === 'prawns' || s === 'shrimp' || s === 'crab') return 'shellfish';
  return s;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeTravelMinutes(lat: number, lng: number, city: string): number {
  const center = CITY_CENTERS[city] || CITY_CENTERS.Bengaluru;
  const km = haversineKm(lat, lng, center.lat, center.lng);
  // Realistic urban delivery pace (~3 min/km + 6 min pickup/handoff), clamped cleanly
  return Math.max(8, Math.min(35, Math.round(6 + km * 2.2)));
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.resolve(__dirname, 'data');

export function generateDataset(): { restaurants: Restaurant[]; dishes: Dish[]; sampleIntents: SampleIntent[] } {
  const rawRestaurants: any[] = JSON.parse(fs.readFileSync(path.join(dataDir, 'restaurants.json'), 'utf8'));
  const rawDishes: any[] = JSON.parse(fs.readFileSync(path.join(dataDir, 'dishes.json'), 'utf8'));
  const rawIntents: any[] = JSON.parse(fs.readFileSync(path.join(dataDir, 'intents.json'), 'utf8'));

  const restaurantMap = new Map<string, any>();
  const restaurants: Restaurant[] = rawRestaurants.map((r) => {
    restaurantMap.set(r.id, r);
    const travelMins = computeTravelMinutes(Number(r.lat), Number(r.lng), r.city);
    return {
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: Number(r.rating),
      lat: Number(r.lat),
      lng: Number(r.lng),
      openHours: r.open_hours || '10:00-23:00',
      priceBand: Number(r.price_band || 2),
      deliveryEtaBase: travelMins,
      isOpen: Boolean(r.is_open),
      description: String(r.description || ''),
      address: `${r.cuisine} District, ${r.city} (${Number(r.lat).toFixed(3)}, ${Number(r.lng).toFixed(3)})`
    };
  });

  const dishes: Dish[] = rawDishes.map((d) => {
    const rest = restaurantMap.get(d.restaurant_id);
    const vegType: 'veg' | 'egg' | 'nonveg' =
      d.veg_type === 'veg' || d.veg_type === 'egg' || d.veg_type === 'nonveg' ? d.veg_type : 'nonveg';
    const allergens: string[] = Array.isArray(d.allergens)
      ? Array.from(new Set<string>(d.allergens.map((a: string) => normalizeAllergen(a))))
      : [];
    const cuisine = rest?.cuisine || 'Multi-cuisine';
    return {
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      description: `${cuisine} dish · Spice ${d.spice_level}/5 · Prep ${d.prep_minutes} mins`,
      cuisine,
      vegType,
      isVeg: vegType === 'veg',
      isJain: Boolean(d.jain_friendly),
      spiceLevel: Number(d.spice_level || 1),
      allergens,
      price: Number(d.price),
      prepTime: Number(d.prep_minutes),
      rating: Number(d.rating)
    };
  });

  const sampleIntents: SampleIntent[] = rawIntents.map((item) => {
    const rawDiet = item.profile?.diet || 'veg';
    const diet: SampleIntent['profile']['diet'] =
      rawDiet === 'egg' || rawDiet === 'eggetarian'
        ? 'eggetarian'
        : rawDiet === 'jain'
        ? 'jain'
        : rawDiet === 'nonveg'
        ? 'nonveg'
        : 'veg';
    const allergens = Array.isArray(item.profile?.allergens)
      ? item.profile.allergens.map((a: string) => normalizeAllergen(a))
      : [];
    const maxTotal = typeof item.expect?.max_total === 'number' ? item.expect.max_total : 600;
    const summaryParts = Object.entries(item.expect || {}).map(([k, v]) => `${k}: ${v}`);

    return {
      id: `intent_${item.id}`,
      numericId: Number(item.id),
      intent: item.text,
      expectedOutcome: summaryParts.join(', ') || 'Respect profile diet and allergens',
      expect: item.expect || {},
      profile: {
        diet,
        allergens,
        city: item.profile?.city || 'Bengaluru',
        budget: maxTotal
      }
    };
  });

  return { restaurants, dishes, sampleIntents };
}
