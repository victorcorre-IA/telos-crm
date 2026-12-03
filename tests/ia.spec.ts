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

test('entrega o Briefing, avisa o Contato e libera as Travas ao devolver ao bot', async ({ page }) => {
  test.setTimeout(65_000);
  const deslocamento = ((24 - new Date().getUTCHours()) % 24) - 12;
  const fuso = deslocamento === 0 ? 'Etc/UTC' : 'Etc/GMT' + (deslocamento > 0 ? '-' : '+') + Math.abs(deslocamento);
  execFileSync('pnpm', ['seed:ia'], {
    env: { ...process.env, TELOS_DEMO_IA_ENVIOS: '1', TELOS_DEMO_FUSO: fuso }, timeout: 15_000,
  });
  await page.goto('/login');
  await page.getByLabel('E-mail', { exact: true }).fill('gestora.ia@telos.example');
  await page.getByLabel('Senha', { exact: true }).fill('Telos-demo-123!');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Central de Atendimento' })).toBeVisible();

  const chat = String(Date.now()) + '@lid';
  function receber(nome: string, contato: string, texto: string) {
    execFileSync('pnpm', ['demo:mensagem', texto], {
      env: { ...process.env, TELOS_DEMO_CHAT_ID: contato, TELOS_DEMO_LINHA: 'ia', TELOS_DEMO_NOME: nome },
      timeout: 15_000,
    });
  }
  const fala = 'Quero falar com um Atendente sobre o meu pedido.';
  receber('Júlia Reis', chat, fala);
  const item = page.getByRole('listitem').filter({ hasText: 'Júlia Reis' });
  await expect(item.getByText('IA atendendo')).toBeVisible();
  await item.getByRole('button').click();
  const conversa = page.getByRole('region', { name: 'Conversa aberta' });
  const briefing = conversa.getByRole('region', { name: 'Briefing da passagem' });
  await expect(briefing.getByText(fala, { exact: true })).toBeVisible({ timeout: 18_000 });
  await expect(briefing.getByText('O Contato pediu que uma pessoa da equipe acompanhe o atendimento.')).toBeVisible();
  const aviso = conversa.locator('article').filter({ hasText: 'Aviso de Passagem para humano' });
  await expect(aviso.getByText('Enviada', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(item.getByText('Aguardando humano')).toBeVisible();
  await conversa.getByRole('button', { name: 'Assumir conversa', exact: true }).click();
  await expect(item.getByText('Com atendente')).toBeVisible();
  await conversa.getByRole('button', { name: 'Devolver ao bot', exact: true }).click();
  await expect(item.getByText('IA atendendo')).toBeVisible();
  await expect(briefing).toHaveCount(0);

  const pedidoAmbiguo = 'Não quero mais receber mensagens de propaganda.';
  receber('Luana Pinto', String(Date.now()) + '@lid', pedidoAmbiguo);
  await page.getByRole('listitem').filter({ hasText: 'Luana Pinto' }).getByRole('button').click();
  await expect(briefing.getByText(pedidoAmbiguo, { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(briefing.getByText(/Possível Opt-out/)).toBeVisible();
  await expect(briefing.getByText('Sem leitura da IA.')).toBeVisible();
});
