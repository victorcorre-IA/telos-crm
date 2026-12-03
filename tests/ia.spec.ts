import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

test('agrupa mensagens e mostra a resposta preparada sem publicar uma mensagem de saída', async ({ page }) => {
  test.setTimeout(45_000);
  execFileSync('pnpm', ['seed:ia'], { timeout: 15_000 });
  await page.goto('/login');
  await page.getByLabel('E-mail', { exact: true }).fill('gestora.ia@telos.example');
  await page.getByLabel('Senha', { exact: true }).fill('Telos-demo-123!');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Central de Atendimento' })).toBeVisible();
  const chat = String(Date.now()) + '@lid';
  function receber(texto: string) {
    execFileSync('pnpm', ['demo:mensagem', texto], {
      env: { ...process.env, TELOS_DEMO_CHAT_ID: chat, TELOS_DEMO_LINHA: 'ia', TELOS_DEMO_NOME: 'Laís Rocha' },
      timeout: 15_000,
    });
  }

  receber('Olá, preciso de ajuda.');
  const item = page.getByRole('listitem').filter({ hasText: 'Olá, preciso de ajuda.' });
  await item.getByRole('button').click();
  const conversa = page.getByRole('region', { name: 'Conversa aberta' });
  await expect(conversa.getByText('Rajada aberta')).toBeVisible();
  receber('É sobre a entrega do meu pedido.');
  await expect(conversa.getByText('2 mensagens na Rajada')).toBeVisible();
  await expect(conversa.getByText('Resposta preparada pela IA')).toBeVisible({ timeout: 16_000 });
  await expect(conversa.getByText(/Envio da IA desabilitado/)).toBeVisible();
  await expect(conversa.locator('article')).toHaveCount(2);
  await expect(conversa.getByRole('button', { name: 'Assumir conversa' })).toBeVisible();
});
