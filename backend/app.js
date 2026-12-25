import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import investigateRoutes from './routes/investigate.js';
import authRoutes from './routes/auth.js';
import workspaceRoutes from './routes/workspace.js';
import { requireDatabase } from './middleware/auth.js';
import { isHealthy } from './services/aiServiceClient.js';

const app = express();
if (process.env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS));
app.use(helmet());
app.use(cors({
  origin: [process.env.FRONTEND_URL, ...(process.env.NODE_ENV === 'production'
    ? [] : ['http://localhost:5173', 'http://localhost:5174'])].filter(Boolean),
}));
app.use((req, res, next) => {
  const start = performance.now();
  res.set('Cache-Control', 'no-store');
  res.on('finish', () => {
    if (req.route?.path === '/progress/:progressId' || req.route?.path === '/api/health') return;
    console.info(JSON.stringify({ method: req.method, route: req.route?.path || 'other',
      status: res.statusCode, durationMs: Math.round(performance.now() - start) }));
  });
  next();
});
app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_req, res) => res.json({
  status: 'ok', service: 'unshell-express', assistant: Boolean(process.env.ASSISTANT_API_KEY),
}));
app.get('/api/ready', async (_req, res) => {
  const database = mongoose.connection.readyState === 1;
  const ai = await isHealthy().catch(() => false);
  res.status(database && ai ? 200 : 503).json({ database, ai });
});

const limit = (max, windowMs = 60_000) => rateLimit({
  limit: max, windowMs, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many requests. Please try again later.' },
});
app.use('/api', limit(240));
app.use(['/api/auth/login', '/api/auth/register'], limit(15, 15 * 60_000));
app.use('/api/auth', requireDatabase, authRoutes);
app.post('/api/workspace/watch/:crn/check', limit(10));
app.use('/api/workspace', workspaceRoutes);
app.use('/api', investigateRoutes);

app.use((err, _req, res, _next) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'PDF exceeds 50 MB.' });
  if (err.name === 'MulterError' || err.status === 400 || err.status === 413) {
    return res.status(err.status || 400).json({ error: 'Invalid or oversized request.' });
  }
  console.error(JSON.stringify({ event: 'request.error', type: err.name }));
  res.status(500).json({ error: 'Request failed. Please try again.' });
});
export default app;
