import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initSchema, UPLOADS_DIR, DB_ENGINE } from './db.js';
import { seedDatabase } from './seed.js';
import { authRouter } from './auth.js';
import { opsRouter } from './routes/operations.js';
import { fieldRouter } from './routes/field.js';
import { toolsRouter } from './routes/tools.js';
import { financeRouter } from './routes/finance.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, '..', 'dist');

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'Dharti Agri Rentals API', database: DB_ENGINE });
});

app.use('/api/auth', authRouter);
app.use('/api', opsRouter);
app.use('/api', fieldRouter);
app.use('/api', toolsRouter);
app.use('/api', financeRouter);

// Serve built React app in production
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// Global error handler
app.use((err, _req, res, _next) => {
  console.error('API Error:', err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

const PORT = Number(process.env.PORT) || 5000;

async function start() {
  await initSchema();
  await seedDatabase(false);
  app.listen(PORT, () => {
    console.log(`🌾 Dharti Agri Rentals server listening on http://localhost:${PORT} [${DB_ENGINE}]`);
  });
}

start().catch((err) => {
  console.error('Failed to start Dharti Agri Rentals server:', err);
  process.exit(1);
});
