/**
 * Vercel Serverless Function entrypoint for /api/* and /mcp.
 */
import { createApiApp } from '../src/server/app.ts';

const app = createApiApp();

export default app;
