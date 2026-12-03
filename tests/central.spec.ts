import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

test('Atendente recebe uma Conversa, assume, responde e vê o bloqueio após Opt-out', async ({ page }) => {
  const horaUtc = new Date().getUTCHours();
  const deslocamento = ((24 - horaUtc) % 24) - 12;
  const fuso = deslocamento === 0 ? 'Etc/UTC' : 'Etc/GMT' + (deslocamento > 0 ? '-' : '+') + Math.abs(deslocamento);
  const chatId = String(Date.now()) + '@lid';
  execFileSync('pnpm', ['seed'], {
    timeout: 15_000,
    env: { ...process.env, TELOS_WAHA_URL: 'http://127.0.0.1:3004', TELOS_DEMO_FUSO: fuso },
  });
  await page.goto('/central');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('E-mail').fill('atendente@telos.example');
  await page.getByLabel('Senha', { exact: true }).fill('Telos-demo-123!');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('button', { name: 'Fila', exact: true })).toBeVisible();

  const navegacoes: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) navegacoes.push(frame.url());
  });
  execFileSync('pnpm', ['demo:mensagem', 'Preciso de ajuda com a entrega.'], {
    timeout: 15_000, env: { ...process.env, TELOS_DEMO_CHAT_ID: chatId },
  });
  const conversa = page.getByRole('listitem').filter({ hasText: 'Preciso de ajuda com a entrega.' });
  await expect(conversa.getByText('Aguardando humano')).toBeVisible();
  await conversa.getByRole('button').click();
  const aberta = page.getByRole('region', { name: 'Conversa aberta' });
  await expect(aberta.getByText('Preciso de ajuda com a entrega.')).toBeVisible();
  await aberta.getByRole('button', { name: 'Assumir conversa' }).click();
  await expect(page.getByRole('button', { name: 'Minhas Conversas' })).toHaveAttribute('aria-pressed', 'true');
  await aberta.getByLabel('Resposta').fill('Olá! Vou conferir a entrega para você.');
  await aberta.getByRole('button', { name: 'Enviar resposta' }).click();
  await expect(aberta.getByText('Enviada', { exact: true })).toBeVisible({ timeout: 12_000 });
  await expect(aberta.getByText('Olá! Vou conferir a entrega para você.')).toBeVisible();

  execFileSync('pnpm', ['demo:mensagem', 'Não quero mais receber mensagens.'], {
    timeout: 15_000, env: { ...process.env, TELOS_DEMO_CHAT_ID: chatId },
  });
  await expect(aberta.getByText(/Opt-out ativo/)).toBeVisible();
  await expect(aberta.getByRole('button', { name: 'Enviar resposta' })).toHaveCount(0);
  expect(navegacoes).toEqual([]);
});
