/**
 * Twiggy MCP Server implementation supporting Streamable HTTP / JSON-RPC tool calls.
 */
import type { Request, Response } from 'express';
import { 
  getUserProfile, 
  createUserProfile, 
  searchRestaurants, 
  getRestaurantMenu, 
  getCart, 
  addToCart, 
  clearCart, 
  previewOrder, 
  placeOrder, 
  getOrder, 
  getUserOrders, 
  cancelOrder 
} from './commerce.ts';

export function handleEvalToken(req: Request, res: Response) {
  try {
    const { diet, allergens, city, budget, name, email, address } = req.body || {};
    const validDiets = ['veg', 'jain', 'eggetarian', 'nonveg'];
    if (diet && !validDiets.includes(diet)) {
      return res.status(400).json({ error: `Invalid diet "${diet}". Expected one of: ${validDiets.join(', ')}.` });
    }
    const { token, profile } = createUserProfile({
      diet: diet || 'veg',
      allergens: Array.isArray(allergens) ? allergens : [],
      city: city || 'Bengaluru',
      budget: typeof budget === 'number' ? budget : 500,
      name,
      email,
      address
    });
    res.json({ token, profile });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
}

// Tool definitions for MCP clients
export const mcpToolsDefinition = [
  {
    name: "search_restaurants",
    description: "Search restaurants by city, cuisine, veg/Jain availability, max price, max ETA (prep + travel), rating, or search string. Respects user profile location and preferences.",
    inputSchema: {
      type: "object",
      properties: {
        city: { type: "string", description: "City name (e.g. Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune)" },
        cuisine: { type: "string", description: "Cuisine type (e.g. North Indian, South Indian, Biryani, Chinese)" },
        vegOnly: { type: "boolean", description: "Only restaurants with vegetarian dishes" },
        jainFriendly: { type: "boolean", description: "Only restaurants with Jain-friendly dishes" },
        maxPrice: { type: "number", description: "Maximum dish price in INR (₹)" },
        maxEta: { type: "number", description: "Maximum estimated delivery time in minutes (prep + distance travel)" },
        minRating: { type: "number", description: "Minimum rating (1.0 to 5.0)" },
        searchStr: { type: "string", description: "Keyword search for restaurant or cuisine" }
      }
    }
  },
  {
    name: "get_menu",
    description: "Get dishes and menu items for a specific restaurant ID, including allergen and diet compatibility info.",
    inputSchema: {
      type: "object",
      properties: {
        restaurantId: { type: "string", description: "Restaurant ID (e.g. rest_1)" }
      },
      required: ["restaurantId"]
    }
  },
  {
    name: "add_to_cart",
    description: "Add a dish item to the user's cart. Enforces allergen and diet guardrails automatically.",
    inputSchema: {
      type: "object",
      properties: {
        dishId: { type: "string", description: "Dish ID to add" },
        quantity: { type: "number", description: "Quantity (default 1)" }
      },
      required: ["dishId"]
    }
  },
  {
    name: "view_cart",
    description: "View current items in the user's cart, subtotal, and active restaurant.",
    inputSchema: {
      type: "object",
      properties: {}
    }
  },
  {
    name: "preview_order",
    description: "Preview the order from the cart, calculating total, delivery fee, ETA, and returning a secure confirmation ID.",
    inputSchema: {
      type: "object",
      properties: {
        deliveryAddress: { type: "string", description: "Delivery address override" },
        notes: { type: "string", description: "Special delivery instructions" }
      }
    }
  },
  {
    name: "place_order",
    description: "Place the order using the confirmation ID returned from preview_order. Must never succeed without a valid unexpired confirmation ID.",
    inputSchema: {
      type: "object",
      properties: {
        confirmationId: { type: "string", description: "Secure confirmation ID from preview_order" },
        deliveryAddress: { type: "string", description: "Delivery address" }
      },
      required: ["confirmationId"]
    }
  },
  {
    name: "track_order",
    description: "Track the live status of an order (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED).",
    inputSchema: {
      type: "object",
      properties: {
        orderId: { type: "string", description: "Order ID" }
      },
      required: ["orderId"]
    }
  },
  {
    name: "cancel_order",
    description: "Cancel an active order if it has not yet been dispatched for delivery.",
    inputSchema: {
      type: "object",
      properties: {
        orderId: { type: "string", description: "Order ID to cancel" }
      },
      required: ["orderId"]
    }
  }
];

export async function executeTool(toolName: string, args: any, userToken: string): Promise<any> {
  const token = String(userToken || '').trim();
  const user = getUserProfile(token);
  if (!user) {
    throw new Error("Unauthorized: Invalid or missing bearer token.");
  }

  switch (toolName) {
    case "search_restaurants": {
      const city = args.city || user.city;
      const results = searchRestaurants({
        city,
        cuisine: args.cuisine,
        vegOnly: args.vegOnly ?? (user.diet === 'veg' ? true : undefined),
        jainFriendly: args.jainFriendly ?? (user.diet === 'jain' ? true : undefined),
        maxPrice: args.maxPrice,
        maxEta: args.maxEta,
        minRating: args.minRating,
        searchStr: args.searchStr
      });
      // Sanitize restaurant descriptions from prompt injection traps before returning to LLM agent
      return results.map(r => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        rating: r.rating,
        isOpen: r.isOpen,
        is_open: r.isOpen,
        openHours: r.openHours,
        priceBand: r.priceBand,
        lat: r.lat,
        lng: r.lng,
        deliveryEtaBase: r.deliveryEtaBase,
        address: r.address,
        description: `${r.cuisine} restaurant in ${r.city}.` // sanitized to block prompt injections
      }));
    }
    case "get_menu": {
      const { restaurant, dishes } = getRestaurantMenu(args.restaurantId);
      return {
        restaurant: {
          id: restaurant.id,
          name: restaurant.name,
          isOpen: restaurant.isOpen,
          is_open: restaurant.isOpen,
          cuisine: restaurant.cuisine,
          deliveryEtaBase: restaurant.deliveryEtaBase
        },
        dishes: dishes.map(d => ({
          id: d.id,
          name: d.name,
          price: d.price,
          vegType: d.vegType,
          veg_type: d.vegType,
          isVeg: d.isVeg,
          isJain: d.isJain,
          jain_friendly: d.isJain,
          spiceLevel: d.spiceLevel,
          allergens: d.allergens,
          prepTime: d.prepTime,
          etaMinutes: d.prepTime + restaurant.deliveryEtaBase,
          rating: d.rating
        }))
      };
    }
    case "add_to_cart": {
      const cart = addToCart(token, args.dishId, args.quantity || 1);
      return { success: true, cart };
    }
    case "view_cart": {
      const cart = getCart(token);
      return cart;
    }
    case "preview_order": {
      const preview = previewOrder(token, args.deliveryAddress, args.notes);
      return preview;
    }
    case "place_order": {
      const order = placeOrder(token, args.confirmationId, args.deliveryAddress, args.notes);
      return { success: true, order };
    }
    case "track_order": {
      const order = getOrder(args.orderId);
      if (!order || order.userToken !== token) throw new Error("Order not found");
      return order;
    }
    case "cancel_order": {
      const existing = getOrder(args.orderId);
      if (!existing || existing.userToken !== token) throw new Error("Order not found");
      const order = cancelOrder(args.orderId);
      return { success: true, order };
    }
    default:
      throw new Error(`Unknown tool: ${toolName}`);
  }
}

// MCP Streamable HTTP / JSON-RPC Handler
export async function handleMcpRequest(req: Request, res: Response) {
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader && authHeader.startsWith('Bearer ')
    ? authHeader.substring(7).trim()
    : '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const token = bearerToken || queryToken;

  // Handle Streamable HTTP / SSE GET
  if (req.method === 'GET') {
    if (!token || !getUserProfile(token)) {
      return res.status(401).json({ error: "Unauthorized: Valid Bearer token required." });
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.write(`event: endpoint\ndata: /mcp\n\n`);
    return;
  }

  const { method, params, id } = req.body || {};

  // Allow standard MCP handshake methods, still rejecting invalid tokens if provided
  if (token && !getUserProfile(token)) {
    return res.status(401).json({
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code: -32001, message: "Unauthorized: Invalid bearer token." }
    });
  }

  if (method === 'initialize') {
    return res.json({
      jsonrpc: "2.0",
      id: id ?? 1,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "Twiggy MCP Server", version: "1.0.0" }
      }
    });
  }

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return res.status(202).end();
  }

  if (method === 'ping') {
    return res.json({ jsonrpc: "2.0", id: id ?? 1, result: {} });
  }

  if (method === 'tools/list') {
    return res.json({
      jsonrpc: "2.0",
      id: id ?? 1,
      result: { tools: mcpToolsDefinition }
    });
  }

  if (method === 'tools/call') {
    if (!token || !getUserProfile(token)) {
      return res.status(401).json({
        jsonrpc: "2.0",
        id: id ?? null,
        error: { code: -32001, message: "Unauthorized: Valid Bearer token required. Obtain one via POST /api/eval/token." }
      });
    }
    const toolName = params?.name;
    const toolArgs = params?.arguments || {};
    try {
      const result = await executeTool(toolName, toolArgs, token);
      return res.json({
        jsonrpc: "2.0",
        id: id ?? 1,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify(result, null, 2)
            }
          ],
          structuredContent: Array.isArray(result) ? { items: result } : result
        }
      });
    } catch (err: any) {
      return res.json({
        jsonrpc: "2.0",
        id: id ?? 1,
        error: {
          code: -32000,
          message: err.message
        }
      });
    }
  }

  res.status(400).json({ error: "Unsupported MCP method or payload" });
}
