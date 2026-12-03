import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';

async function entrar(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill('Telos-demo-123!');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Central de Atendimento' })).toBeVisible();
}

function receber(texto: string, linha: 'a' | 'b' | 'devolucao', nome: string, chatId: string) {
  execFileSync('pnpm', ['demo:mensagem', texto], {
    env: { ...process.env, TELOS_DEMO_LINHA: linha, TELOS_DEMO_NOME: nome, TELOS_DEMO_CHAT_ID: chatId },
    timeout: 15_000,
  });
}

test('usa presença por aba, envia leads pelo Rodízio e respeita a Carteira configurada pelo Gestor', async ({ browser, page }) => {
  test.setTimeout(60_000);
  const deslocamento = ((24 - new Date().getUTCHours()) % 24) - 12;
  const fuso = deslocamento === 0 ? 'Etc/UTC' : 'Etc/GMT' + (deslocamento > 0 ? '-' : '+') + Math.abs(deslocamento);
  execFileSync('pnpm', ['seed:distribuicao'], { env: { ...process.env, TELOS_DEMO_FUSO: fuso }, timeout: 15_000 });

  const contextoAna = await browser.newContext();
  const contextoBruno = await browser.newContext();
  try {
    const ana = await contextoAna.newPage();
    const bruno = await contextoBruno.newPage();
    await Promise.all([
      entrar(page, 'gestora.distribuicao@telos.example'),
      entrar(ana, 'ana.distribuicao@telos.example'),
      entrar(bruno, 'bruno.distribuicao@telos.example'),
    ]);
    for (const atendente of [ana, bruno]) {
      await expect(atendente.getByText('Online', { exact: true })).toBeVisible();
      const plantao = atendente.getByRole('button', { name: 'Plantão', exact: true });
      await expect(plantao).toBeEnabled();
      if (await plantao.getAttribute('aria-pressed') === 'false') await plantao.click();
      await expect(plantao).toHaveAttribute('aria-pressed', 'true');
      await atendente.getByRole('button', { name: 'Minhas Conversas', exact: true }).click();
    }

    const outraAba = await contextoAna.newPage();
    await outraAba.goto('/central');
    await expect(outraAba.getByText('Online', { exact: true })).toBeVisible();
    await ana.close();
    await outraAba.getByRole('button', { name: 'Minhas Conversas', exact: true }).click();

    const chat = String(Date.now()) + '@lid';
    receber('Quero informações sobre a entrega.', 'a', 'Lívia Rocha', chat);
    const lead = outraAba.getByRole('listitem').filter({ hasText: 'Quero informações sobre a entrega.' });
    await expect(lead.getByText('Rodízio', { exact: true })).toBeVisible({ timeout: 12_000 });

    await page.getByRole('link', { name: 'Distribuição', exact: true }).click();
    await page.getByLabel('Carteira de Lívia Rocha', { exact: true }).selectOption({ label: 'Ana Souza' });
    await expect(page.getByText('Carteira atualizada.')).toBeVisible();
    await page.getByRole('combobox', { name: 'Atendente', exact: true }).selectOption({ label: 'Bruno Lima' });
    await page.getByLabel('Capacidade', { exact: true }).fill('3');
    await page.getByRole('button', { name: 'Salvar Jornada e Capacidade' }).click();
    await expect(page.getByText('Jornada e Capacidade salvas.')).toBeVisible();

    receber('Voltei pela outra Linha.', 'b', 'Lívia Rocha', chat);
    const atribuida = outraAba.getByRole('listitem').filter({ hasText: 'Voltei pela outra Linha.' });
    await expect(atribuida.getByText('Carteira', { exact: true })).toBeVisible({ timeout: 12_000 });
    receber('Tenho uma dúvida.', 'a', 'Paula Nunes', String(Date.now()) + '@lid');
    await expect(bruno.getByRole('listitem').filter({ hasText: 'Paula Nunes' }).getByText('Rodízio', { exact: true }))
      .toBeVisible({ timeout: 12_000 });

    const ultimaAba = await contextoAna.newPage();
    await ultimaAba.goto('/central');
    await expect(ultimaAba.getByText('Online', { exact: true })).toBeVisible();
    await outraAba.getByRole('button', { name: 'Sair', exact: true }).click();
    await expect(outraAba).toHaveURL(/\/login$/);
    await expect(ultimaAba).toHaveURL(/\/login$/);
    await page.getByRole('button', { name: 'Atualizar', exact: true }).click();
    await page.getByRole('combobox', { name: 'Atendente', exact: true }).selectOption({ label: 'Ana Souza' });
    await expect(page.getByText(/Offline · Em Plantão/)).toBeVisible();
  } finally {
    await Promise.all([contextoAna.close(), contextoBruno.close()]);
  }
});

async function definirPlantao(page: Page, ligado: boolean) {
  const plantao = page.getByRole('button', { name: 'Plantão', exact: true });
  await expect(plantao).toBeEnabled();
  if (await plantao.getAttribute('aria-pressed') !== String(ligado)) await plantao.click();
  await expect(plantao).toHaveAttribute('aria-pressed', String(ligado));
}

test('avisa só o Gestor quando acaba a espera e devolve ao Rodízio quando o Dono da conversa não responde', async ({ browser, page }) => {
  test.setTimeout(70_000);
  const deslocamento = ((24 - new Date().getUTCHours()) % 24) - 12;
  const fuso = deslocamento === 0 ? 'Etc/UTC' : 'Etc/GMT' + (deslocamento > 0 ? '-' : '+') + Math.abs(deslocamento);
  execFileSync('pnpm', ['seed:distribuicao', '--devolucao'], { env: { ...process.env, TELOS_DEMO_FUSO: fuso }, timeout: 15_000 });

  const ana = await browser.newPage();
  const bruno = await browser.newPage();
  try {
    await Promise.all([
      entrar(page, 'gestora.devolucao@telos.example'),
      entrar(ana, 'ana.devolucao@telos.example'),
      entrar(bruno, 'bruno.devolucao@telos.example'),
    ]);
    await Promise.all([definirPlantao(ana, false), definirPlantao(bruno, false)]);
    receber('Gostaria de falar com um Atendente.', 'devolucao', 'Joana Lima', String(Date.now()) + '@lid');
    const semElegivel = page.getByRole('listitem').filter({ hasText: 'Joana Lima' });
    await expect(semElegivel.getByText('Aguardando humano')).toBeVisible();
    await expect(semElegivel.getByText('Sem Atendente Elegível')).toBeVisible({ timeout: 16_000 });
    await page.getByRole('button', { name: 'Ver alertas', exact: true }).click();
    await expect(semElegivel).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(1);
    await page.getByRole('button', { name: 'Ver todas as Conversas' }).click();
    const naFila = ana.getByRole('listitem').filter({ hasText: 'Joana Lima' });
    await expect(naFila).toBeVisible();
    await expect(naFila.getByText('Sem Atendente Elegível')).toHaveCount(0);

    await definirPlantao(ana, true);
    receber('Preciso de ajuda com o meu pedido.', 'devolucao', 'Luís Teixeira', String(Date.now()) + '@lid');
    const devolvida = page.getByRole('listitem').filter({ hasText: 'Luís Teixeira' });
    await expect(devolvida.getByText('Ana Souza')).toBeVisible({ timeout: 10_000 });
    await bruno.getByRole('button', { name: 'Minhas Conversas', exact: true }).click();
    await definirPlantao(bruno, true);
    await expect(devolvida.getByText('Bruno Lima')).toBeVisible({ timeout: 22_000 });
    await expect(devolvida.getByText('Devolução ao rodízio · 1 de 2')).toBeVisible();
    await expect(bruno.getByRole('listitem').filter({ hasText: 'Luís Teixeira' })).toBeVisible();
  } finally {
    await Promise.all([ana.close(), bruno.close()]);
  }
});
