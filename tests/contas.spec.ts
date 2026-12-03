import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const senhaProvisoria = 'Provisoria-456!';
const novaSenha = 'Definitiva-789!';

async function entrar(page: Page, email: string, senha: string) {
  await page.goto('/login');
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
}

async function trocarSenha(page: Page) {
  await expect(page.getByRole('heading', { name: 'Trocar Senha provisória' })).toBeVisible();
  await page.getByLabel('Senha atual', { exact: true }).fill(senhaProvisoria);
  await page.getByLabel('Nova senha', { exact: true }).fill(novaSenha);
  await page.getByLabel('Confirmar nova senha', { exact: true }).fill(novaSenha);
  await page.getByRole('button', { name: 'Salvar nova senha' }).click();
  await expect(page.getByRole('heading', { name: 'Central de Atendimento' })).toBeVisible();
}

test('Equipe Telos cria Empresa e Gestor, que troca a senha, cria um Atendente e pode desativá-lo', async ({ page }) => {
  test.setTimeout(60_000);
  execFileSync('pnpm', ['seed'], { timeout: 15_000 });
  const id = randomUUID().slice(0, 8);
  const emailGestor = `gestor-${id}@example.test`;
  const emailAtendente = `atendente-${id}@example.test`;

  await entrar(page, 'equipe@telos.example', 'Telos-demo-123!');
  const empresa = page.getByRole('form', { name: 'Criar Empresa e primeiro Gestor' });
  await empresa.getByLabel('Nome da Empresa').fill(`Empresa de teste ${id}`);
  await empresa.getByLabel('Nome do Gestor').fill('Gestor de teste');
  await empresa.getByLabel('E-mail do Gestor').fill(emailGestor);
  await empresa.getByLabel('Senha provisória').fill(senhaProvisoria);
  await empresa.getByRole('button', { name: 'Criar Empresa e Gestor' }).click();
  await expect(page.getByText('Empresa e Gestor criados.')).toBeVisible();
  await page.getByRole('button', { name: 'Sair', exact: true }).click();

  await entrar(page, emailGestor, senhaProvisoria);
  await expect(page).toHaveURL(/\/trocar-senha$/);
  await page.goto('/contas');
  await expect(page).toHaveURL(/\/trocar-senha$/);
  await trocarSenha(page);

  await page.getByRole('link', { name: 'Gerenciar Contas' }).click();
  const atendente = page.getByRole('form', { name: 'Criar Atendente' });
  await atendente.getByLabel('Nome do Atendente').fill('Atendente de teste');
  await atendente.getByLabel('E-mail do Atendente').fill(emailAtendente);
  await atendente.getByLabel('Senha provisória').fill(senhaProvisoria);
  await atendente.getByRole('button', { name: 'Criar Atendente' }).click();
  const linha = page.getByRole('row').filter({ hasText: emailAtendente });
  await expect(linha.getByText('Senha provisória')).toBeVisible();
  await page.getByRole('button', { name: 'Sair', exact: true }).click();

  await entrar(page, emailAtendente, senhaProvisoria);
  await trocarSenha(page);
  await expect(page.getByText('Seu acesso como Atendente está pronto.')).toBeVisible();
  await page.getByRole('button', { name: 'Sair', exact: true }).click();

  await entrar(page, emailGestor, novaSenha);
  await page.getByRole('link', { name: 'Gerenciar Contas' }).click();
  await expect(linha.getByText('Ativo', { exact: true })).toBeVisible();
  await linha.getByRole('button', { name: 'Desativar' }).click();
  await expect(linha.getByText('Desativado')).toBeVisible();
});
