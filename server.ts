/**
 * Twiggy Genie Full-Stack Express Server with Vite integration.
 */
import express from 'express';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { handleEvalToken, handleMcpRequest } from './src/server/mcpServer.js';
import { handleAgentChat } from './src/server/agent.js';
import { runEvaluationSuite } from './src/server/evals.js';
import { getMealContext } from './src/server/context.js';
import {
  createGroupOrder,
  addGroupOrderItem,
  getGroupOrderSummary,
  lockGroupOrder
} from './src/server/groupOrders.js';
import {
  sampleIntents,
  searchRestaurants,
  getRestaurantMenu,
  getUserProfile,
  getPublicUserProfile,
  signupUser,
  loginUser,
  getCart,
  addToCart,
  clearCart,
  previewOrder,
  placeOrder,
  getOrder,
  getUserOrders,
  cancelOrder,
  createUserProfile
} from './src/server/commerce.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function extractToken(req: express.Request): string {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) return auth.substring(7).trim();
  if (typeof req.query.token === 'string' && req.query.token.trim()) return req.query.token.trim();
  if (req.body && typeof req.body.token === 'string' && req.body.token.trim()) return req.body.token.trim();
  return '';
}

function requireUser(req: express.Request, res: express.Response): string | null {
  const token = extractToken(req);
  if (!token || !getUserProfile(token)) {
    res.status(401).json({ error: 'Unauthorized: Valid Bearer token required.' });
    return null;
  }
  return token;
}

async function startServer() {
  const app = express();
  app.use(express.json());

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'twiggy-genie' });
  });

  // Auth routes (M1)
  app.post('/api/auth/signup', (req, res) => {
    try {
      const result = signupUser(req.body || {});
      res.status(201).json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const { email, password } = req.body || {};
      const result = loginUser(email, password);
      res.json(result);
    } catch (err: any) {
      res.status(401).json({ error: err.message });
    }
  });

  // Test token endpoint required by brief
  app.post('/api/eval/token', handleEvalToken);

  // MCP endpoint (Streamable HTTP / JSON-RPC)
  app.all('/mcp', handleMcpRequest);

  // Genie Agent chat endpoint
  app.post('/api/agent/chat', async (req, res) => {
    try {
      const result = await handleAgentChat(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Genie Agent streaming SSE endpoint (G1: streaming replies + live tool-call trace)
  app.post('/api/agent/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (payload: any) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      await handleAgentChat(req.body || {}, (event) => send(event));
    } catch (err: any) {
      send({ type: 'error', error: err.message, reply: `Error: ${err.message}` });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  // Time-of-day (IST) & city weather contextual suggestions
  app.get('/api/context', (req, res) => {
    const city = typeof req.query.city === 'string' && req.query.city.trim() ? req.query.city.trim() : 'Bengaluru';
    res.json(getMealContext(city));
  });

  // Group Orders (shareable link collaborative cart + per-member guardrails + bill split)
  app.post('/api/group/create', (req, res) => {
    const token = requireUser(req, res);
    if (!token) return;
    try {
      const user = getPublicUserProfile(token);
      const { restaurantId, hostName, city } = req.body || {};
      const group = createGroupOrder({
        hostToken: token,
        hostName: hostName || user?.name || 'Host',
        city: city || user?.city || 'Bengaluru',
        restaurantId
      });
      res.status(201).json(getGroupOrderSummary(group.code));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/group/:code', (req, res) => {
    try {
      res.json(getGroupOrderSummary(req.params.code));
    } catch (err: any) {
      res.status(404).json({ error: err.message });
    }
  });

  app.post('/api/group/:code/add', (req, res) => {
    try {
      const { memberName, dishId, quantity, diet, allergens } = req.body || {};
      addGroupOrderItem(req.params.code, { memberName, dishId, quantity, diet, allergens });
      res.json(getGroupOrderSummary(req.params.code));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/group/:code/lock', (req, res) => {
    const token = requireUser(req, res);
    if (!token) return;
    try {
      lockGroupOrder(req.params.code, token);
      res.json(getGroupOrderSummary(req.params.code));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Evals run endpoint
  app.post('/api/evals/run', async (_req, res) => {
    try {
      const summary = await runEvaluationSuite();
      res.json(summary);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Commerce REST endpoints
  app.get('/api/restaurants', (req, res) => {
    const { city, cuisine, search, vegOnly, jainFriendly, maxPrice, maxEta, minRating } = req.query;
    const results = searchRestaurants({
      city: city as string | undefined,
      cuisine: cuisine as string | undefined,
      searchStr: search as string | undefined,
      vegOnly: vegOnly === 'true',
      jainFriendly: jainFriendly === 'true',
      maxPrice: maxPrice ? Number(maxPrice) : undefined,
      maxEta: maxEta ? Number(maxEta) : undefined,
      minRating: minRating ? Number(minRating) : undefined
    });
    res.json(results);
  });

  app.get('/api/restaurants/:id/menu', (req, res) => {
    try {
      const data = getRestaurantMenu(req.params.id);
      res.json(data);
    } catch (err: any) {
      res.status(404).json({ error: err.message });
    }
  });

  app.get('/api/profile', (req, res) => {
    const token = requireUser(req, res);
    if (!token) return;
    res.json(getPublicUserProfile(token));
  });

  app.post('/api/profile', (req, res) => {
    const { token, profile } = createUserProfile(req.body || {});
    res.json({ token, profile });
  });

  app.get('/api/cart', (req, res) => {
    const token = requireUser(req, res);
    if (!token) return;
    res.json(getCart(token));
  });

  app.post('/api/cart/add', (req, res) => {
    const token = requireUser(req, res);
    if (!token) return;
    try {
      const { dishId, quantity } = req.body || {};
      const cart = addToCart(token, dishId, quantity ?? 1);
      res.json(cart);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/cart/clear', (req, res) => {
    const token = requireUser(req, res);
    if (!token) return;
    res.json(clearCart(token));
  });

  app.post('/api/order/preview', (req, res) => {
    const token = requireUser(req, res);
    if (!token) return;
    try {
      const { deliveryAddress, notes } = req.body || {};
      const preview = previewOrder(token, deliveryAddress, notes);
      res.json(preview);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/order/place', (req, res) => {
    const token = requireUser(req, res);
    if (!token) return;
    try {
      const { confirmationId, deliveryAddress, notes } = req.body || {};
      const order = placeOrder(token, confirmationId, deliveryAddress, notes);
      res.json({ success: true, order });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/orders', (req, res) => {
    const token = requireUser(req, res);
    if (!token) return;
    res.json(getUserOrders(token));
  });

  // Live order tracking SSE stream (G3)
  app.get('/api/orders/:id/stream', (req, res) => {
    const token = requireUser(req, res);
    if (!token) return;
    const order = getOrder(req.params.id);
    if (!order || order.userToken !== token) {
      return res.status(404).json({ error: 'Order not found' });
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    let lastStatus = '';
    const push = () => {
      const current = getOrder(req.params.id);
      if (!current) {
        res.end();
        return;
      }
      if (current.status !== lastStatus) {
        lastStatus = current.status;
        res.write(`data: ${JSON.stringify(current)}\n\n`);
      }
      if (current.status === 'DELIVERED' || current.status === 'CANCELLED') {
        clearInterval(timer);
        res.end();
      }
    };
    push();
    const timer = setInterval(push, 2000);
    req.on('close', () => clearInterval(timer));
  });

  app.post('/api/order/cancel', (req, res) => {
    const token = requireUser(req, res);
    if (!token) return;
    try {
      const { orderId } = req.body || {};
      const existing = getOrder(orderId);
      if (!existing || existing.userToken !== token) {
        return res.status(404).json({ error: 'Order not found' });
      }
      const order = cancelOrder(orderId);
      res.json({ success: true, order });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/intents', (_req, res) => {
    res.json(sampleIntents);
  });

  // Static production serving vs Vite dev middleware
  const distPath = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distPath);
  if (isProd) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Twiggy Genie running on http://localhost:${port}`);
  });
}

startServer();
