import { defineConfig } from '@playwright/test';

const reuseExistingServer = process.env.TELOS_E2E_SERVIDORES_ATIVOS === '1';

export default defineConfig({
  testDir: 'tests',
  use: { baseURL: 'http://127.0.0.1:3000', browserName: 'chromium' },
  webServer: [
    { command: 'pnpm waha:simular', url: 'http://127.0.0.1:3004/health', timeout: 15_000, reuseExistingServer },
    {
      command: 'pnpm dev:api',
      port: 3001,
      timeout: 120_000,
      reuseExistingServer,
      env: {
        TELOS_DISTRIBUICAO_DEMO_INTERVALO_MS: '1000',
        TELOS_DEVOLUCAO_DEMO_PRAZO_MS: '12000',
        TELOS_TURNOS_IA: '1',
      },
    },
    { command: 'pnpm dev:web', url: 'http://127.0.0.1:3000', timeout: 120_000, reuseExistingServer },
  ],
});
