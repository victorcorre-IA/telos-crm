import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { configurarHttp } from '../src/http.js';

const senha = 'Provisoria-456!';
const novaSenha = 'Definitiva-789!';
const projeto = 'demo-telos';
const admin = initializeApp({ projectId: projeto }, 'teste-contas');
const auth = getAuth(admin);
const firestore = getFirestore(admin);
let app: NestExpressApplication;
let base: string;

beforeAll(async () => {
  expect(process.env.FIREBASE_AUTH_EMULATOR_HOST).toBeTruthy();
  expect(process.env.FIRESTORE_EMULATOR_HOST).toBeTruthy();
  process.env.FIREBASE_PROJECT_ID = projeto;
  process.env.WAHA_WEBHOOK_HMAC_KEY =
    'chave-publica-apenas-para-o-teste-do-webhook';
  process.env.WEB_ORIGIN = 'http://127.0.0.1:3000';
  const { AppModule } = await import('../src/app.module.js');
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = module.createNestApplication<NestExpressApplication>({
    logger: false,
    rawBody: true,
  });
  configurarHttp(app);
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});
afterAll(async () => {
  await app?.close();
  await deleteApp(admin);
});

async function login(email: string, password: string) {
  return fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
      signal: AbortSignal.timeout(5_000),
    },
  );
}

async function token(email: string, password = senha) {
  const resposta = await login(email, password);
  expect(resposta.status).toBe(200);
  return z.object({ idToken: z.string() }).parse(await resposta.json()).idToken;
}

function api(
  path: string,
  authorization?: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
) {
  return fetch(base + path, {
    method,
    headers: {
      ...(authorization && { authorization: `Bearer ${authorization}` }),
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
}

async function equipeTelos() {
  const email = `equipe-${randomUUID()}@example.test`;
  const equipe = await auth.createUser({ email, password: senha });
  await auth.setCustomUserClaims(equipe.uid, {
    papel: 'equipeTelos',
    trocarSenha: false,
  });
  await firestore
    .doc(`equipeTelos/${equipe.uid}`)
    .set({ nome: 'Equipe Telos', email, ativo: true });
  return token(email);
}

function dadosConta(nome: string) {
  return {
    nome,
    email: `${randomUUID()}@example.test`,
    senhaProvisoria: senha,
  };
}

const empresaCriada = z.object({
  empresaId: z.string(),
  gestor: z.object({ uid: z.string() }),
});
async function criarEmpresa(
  telos: string,
  gestor = dadosConta('Gestor de teste'),
) {
  const resposta = await api('/contas/empresas', telos, {
    nome: 'Empresa de teste',
    gestor,
  });
  expect(resposta.status).toBe(201);
  return empresaCriada.parse(await resposta.json());
}

async function trocar(
  credencial: string,
  senhaAtual: string,
  senhaNova: string,
) {
  return api('/acesso/trocar-senha', credencial, {
    senhaAtual,
    novaSenha: senhaNova,
  });
}

async function concluirPrimeiroAcesso(email: string) {
  expect((await trocar(await token(email), senha, novaSenha)).status).toBe(204);
  return token(email, novaSenha);
}

it('Equipe Telos cria Empresa e primeiro Gestor sem duplicar em reentregas', async () => {
  const telos = await equipeTelos();
  const gestor = dadosConta('Gestor de teste');
  expect(
    (
      await api('/contas/empresas', undefined, {
        nome: 'Empresa de teste',
        gestor,
      })
    ).status,
  ).toBe(401);
  const primeira = await criarEmpresa(telos, gestor);
  expect(
    await criarEmpresa(telos, {
      ...gestor,
      senhaProvisoria: 'OutraSenha-999!',
    }),
  ).toEqual(primeira);
  expect((await login(gestor.email, senha)).status).toBe(200);
  expect((await login(gestor.email, 'OutraSenha-999!')).status).toBe(400);

  const authGestor = await auth.getUserByEmail(gestor.email);
  expect(authGestor.customClaims).toEqual({
    papel: 'gestor',
    empresaId: primeira.empresaId,
    trocarSenha: true,
  });
  expect(authGestor.uid).toBe(primeira.gestor.uid);
  expect(
    (
      await firestore
        .doc(`empresas/${primeira.empresaId}/atendentes/${authGestor.uid}`)
        .get()
    ).get('primeiroAcessoEm'),
  ).toBeNull();
});

it('bloqueia a Senha provisória na API e no Firestore e libera após a troca confirmada', async () => {
  const telos = await equipeTelos();
  const gestor = dadosConta('Gestor primeiro acesso');
  const { empresaId } = await criarEmpresa(telos, gestor);
  await firestore
    .doc(`empresas/${empresaId}/conversas/exemplo`)
    .set({ estado: 'aguardandoHumano' });
  const provisoria = await token(gestor.email);
  expect((await api('/acesso/sessao', provisoria)).status).toBe(403);
  expect((await api('/contas/empresas', provisoria)).status).toBe(403);
  expect((await lerConversa(empresaId, provisoria)).status).toBe(403);
  expect((await trocar(provisoria, senha, senha)).status).toBe(400);
  expect((await trocar(provisoria, 'OutraSenha-123', novaSenha)).status).toBe(
    401,
  );
  expect((await trocar(provisoria, senha, novaSenha)).status).toBe(204);
  const nova = await token(gestor.email, novaSenha);
  expect((await login(gestor.email, senha)).status).toBe(400);
  expect((await api('/acesso/sessao', provisoria)).ok).toBe(false);
  expect((await api('/acesso/sessao', nova)).status).toBe(200);
  expect((await lerConversa(empresaId, nova)).status).toBe(200);
  expect((await trocar(nova, novaSenha, 'OutraSenha-123')).status).toBe(403);
}, 35_000);

async function lerConversa(empresaId: string, credencial: string) {
  return fetch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${projeto}/databases/(default)/documents/empresas/${empresaId}/conversas/exemplo`,
    {
      headers: { authorization: `Bearer ${credencial}` },
      signal: AbortSignal.timeout(5_000),
    },
  );
}

it('Gestor cria e desativa Atendentes da própria Empresa e Equipe Telos administra qualquer Empresa', async () => {
  const telos = await equipeTelos();
  const gestor = dadosConta('Gestor de teste');
  const outra = await criarEmpresa(telos);
  const { empresaId } = await criarEmpresa(telos, gestor);
  const sessao = await concluirPrimeiroAcesso(gestor.email);
  const atendente = dadosConta('Atendente de teste');

  expect(
    (
      await api('/contas/empresas', sessao, {
        nome: 'Indevida',
        gestor: atendente,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await api(
        `/contas/empresas/${outra.empresaId}/atendentes`,
        sessao,
        atendente,
      )
    ).status,
  ).toBe(403);
  const caminho = `/contas/empresas/${empresaId}/atendentes`;
  const resposta = await api(caminho, sessao, atendente);
  expect(resposta.status).toBe(201);
  expect((await api(caminho, telos)).status).toBe(200);
  const outraResposta = await api(
    `/contas/empresas/${outra.empresaId}/atendentes`,
    telos,
    dadosConta('Criado pela Equipe Telos'),
  );
  expect(outraResposta.status).toBe(201);
  const { uid } = z.object({ uid: z.string() }).parse(await resposta.json());
  const autenticado = await concluirPrimeiroAcesso(atendente.email);
  expect((await api('/acesso/sessao', autenticado)).status).toBe(200);
  expect((await api(caminho, autenticado)).status).toBe(403);
  expect((await api(`${caminho}/${uid}/desativar`, sessao, {})).status).toBe(
    204,
  );
  expect((await api('/acesso/sessao', autenticado)).ok).toBe(false);
  expect((await login(atendente.email, novaSenha)).status).toBe(400);
  expect((await api(caminho, telos, atendente)).status).toBe(409);
}, 55_000);

it('retira o acesso de Gestor mesmo para um token emitido antes da mudança de papel', async () => {
  const telos = await equipeTelos();
  const gestor = dadosConta('Gestor com papel alterado');
  const {
    empresaId,
    gestor: { uid },
  } = await criarEmpresa(telos, gestor);
  await firestore
    .doc(`empresas/${empresaId}/conversas/exemplo`)
    .set({ estado: 'aguardandoHumano' });
  const antiga = await concluirPrimeiroAcesso(gestor.email);
  expect((await lerConversa(empresaId, antiga)).status).toBe(200);
  const rota = `/contas/empresas/${empresaId}/atendentes/${uid}/papel`;
  expect(
    (await api(rota, antiga, { papel: 'atendente' }, 'PATCH')).status,
  ).toBe(403);
  expect((await api(rota, telos, { papel: 'atendente' }, 'PATCH')).status).toBe(
    204,
  );
  expect((await api('/acesso/sessao', antiga)).ok).toBe(false);
  expect((await lerConversa(empresaId, antiga)).status).toBe(403);
  const nova = await token(gestor.email, novaSenha);
  const sessao = await api('/acesso/sessao', nova);
  expect(await sessao.json()).toMatchObject({
    empresaId,
    papel: 'atendente',
    trocarSenha: false,
  });
  expect((await lerConversa(empresaId, nova)).status).toBe(403);

  expect((await api(rota, telos, { papel: 'gestor' }, 'PATCH')).status).toBe(
    204,
  );
  expect((await lerConversa(empresaId, antiga)).status).toBe(403);
  const restaurada = await token(gestor.email, novaSenha);
  expect((await lerConversa(empresaId, restaurada)).status).toBe(200);
  expect(
    (
      await api(
        `/contas/empresas/${empresaId}/atendentes/${uid}/desativar`,
        telos,
        {},
      )
    ).status,
  ).toBe(204);
  expect((await lerConversa(empresaId, restaurada)).status).toBe(403);
}, 35_000);

it('aceita apenas uma troca de Senha provisória concorrente', async () => {
  const telos = await equipeTelos();
  const gestor = dadosConta('Troca concorrente');
  await criarEmpresa(telos, gestor);
  const provisoria = await token(gestor.email);
  const senhas = ['Definitiva-123!', 'Definitiva-456!'];
  const respostas = await Promise.all(
    senhas.map((nova) => trocar(provisoria, senha, nova)),
  );
  expect(respostas.filter(({ status }) => status === 204)).toHaveLength(1);
  for (const [indice, resposta] of respostas.entries()) {
    expect((await login(gestor.email, senhas[indice])).ok).toBe(
      resposta.status === 204,
    );
  }
}, 35_000);
