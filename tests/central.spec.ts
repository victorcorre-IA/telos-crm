import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

test('recebe uma mensagem na Central sem recarregar o documento', async ({ page }) => {
  execFileSync('pnpm', ['seed'], { timeout: 15_000 });
  await page.goto('/central');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('E-mail').fill('gestor@telos.example');
  await page.getByLabel('Senha', { exact: true }).fill('Telos-demo-123!');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Central de Atendimento' })).toBeVisible();

  const navegacoes: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) navegacoes.push(frame.url());
  });
  await expect(page.getByText('Nenhuma Conversa recebida.')).toBeVisible();
  execFileSync('pnpm', ['demo:mensagem'], { timeout: 15_000 });
  const conversa = page.getByRole('listitem').filter({ hasText: 'Contato de teste' });
  await expect(conversa.getByText('Olá, preciso de atendimento.')).toBeVisible();
  await expect(conversa.getByText('Aguardando humano')).toBeVisible();
  expect(navegacoes).toEqual([]);
  await expect(page.getByRole('listitem')).toHaveCount(1);
});
