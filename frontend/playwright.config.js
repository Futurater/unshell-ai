import { defineConfig } from '@playwright/test';
import process from 'node:process';
import { randomUUID } from 'node:crypto';

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: 'http://127.0.0.1:5187',
    channel: process.env.BROWSER_CHANNEL || undefined,
  },
  webServer: [
    {
      cwd: '../ai-service',
      command: 'python -m uvicorn tests.browser_fixture:app --port 8187',
      url: 'http://127.0.0.1:8187/health',
    },
    {
      cwd: '../backend',
      command: 'node server.js',
      env: {
        MONGO_URI: (process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017') + '/browser_' + randomUUID(),
        PORT: '5087', FRONTEND_URL: 'http://127.0.0.1:5187', AI_SERVICE_URL: 'http://127.0.0.1:8187',
        JWT_SECRET: randomUUID(), ASSISTANT_API_KEY: '',
      },
      url: 'http://127.0.0.1:5087/api/ready',
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5187 --strictPort',
      env: { VITE_API_BASE_URL: 'http://127.0.0.1:5087/api' },
      url: 'http://127.0.0.1:5187',
    },
  ],
});
