import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { z } from 'zod';
import { configurarHttp } from '../src/http.js';

const projeto = 'demo-telos';
const gestor = {
  empresaId: 'empresa-acesso',
  papel: 'gestor',
  trocarSenha: false,
};
const senha = 'somente-teste-123!';
const admin = initializeApp({ projectId: projeto }, 'teste-acesso');
const auth = getAuth(admin);
let app: NestExpressApplication;

beforeAll(async () => {
  expect(process.env.FIREBASE_AUTH_EMULATOR_HOST).toBeTruthy();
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
});

afterAll(async () => {
  await app?.close();
  await deleteApp(admin);
});

it('responde à sondagem de inicialização sem credenciais', async () => {
  const resposta = await fetch(`${await app.getUrl()}/healthz`);

  expect(resposta.status).toBe(200);
  expect(await resposta.json()).toEqual({ status: 'ok' });
});

async function entrar(claims: typeof gestor) {
  const email = `gestor-${randomUUID()}@example.test`;
  const usuario = await auth.createUser({ email, password: senha });
  await auth.setCustomUserClaims(usuario.uid, claims);
  await getFirestore(admin)
    .doc(`empresas/${claims.empresaId}/atendentes/${usuario.uid}`)
    .set({
      nome: 'Gestor de teste',
      email,
      papel: claims.papel,
      ativo: true,
      primeiroAcessoEm: claims.trocarSenha ? null : new Date(),
    });
  try {
    const resposta = await fetch(
      `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email,
          password: senha,
          returnSecureToken: true,
        }),
        signal: AbortSignal.timeout(5_000),
      },
    );
    return {
      uid: usuario.uid,
      token: z.object({ idToken: z.string() }).parse(await resposta.json())
        .idToken,
    };
  } catch (error) {
    await auth.deleteUser(usuario.uid);
    throw error;
  }
}

it('a sessão usa as claims verificadas e bloqueia token ausente e Senha provisória', async () => {
  const base = await app.getUrl();
  expect((await fetch(`${base}/acesso/sessao`)).status).toBe(401);
  const normal = await entrar(gestor);
  const provisoria = await entrar({ ...gestor, trocarSenha: true });
  try {
    const consultar = (token: string) =>
      fetch(`${base}/acesso/sessao`, {
        headers: { authorization: `Bearer ${token}` },
      });
    const resposta = await consultar(normal.token);
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual(gestor);
    expect((await consultar(provisoria.token)).status).toBe(403);
  } finally {
    await Promise.all([
      auth.deleteUser(normal.uid),
      auth.deleteUser(provisoria.uid),
    ]);
  }
});

it('permite a consulta do Gestor na própria Empresa e nega acesso indevido', async () => {
  const ambiente = await initializeTestEnvironment({
    projectId: projeto,
    firestore: {
      rules: await readFile(
        new URL('../../../firestore.rules', import.meta.url),
        'utf8',
      ),
    },
  });
  try {
    await ambiente.withSecurityRulesDisabled(async (contexto) => {
      await setDoc(
        doc(
          contexto.firestore(),
          'empresas/empresa-acesso/atendentes/gestor-acesso',
        ),
        {
          papel: 'gestor',
          ativo: true,
          primeiroAcessoEm: new Date(),
        },
      );
      await setDoc(
        doc(
          contexto.firestore(),
          'empresas/empresa-acesso/conversas/conversa-acesso',
        ),
        { estado: 'aguardandoHumano' },
      );
    });
    const contexto = ambiente.authenticatedContext('gestor-acesso', gestor);
    const conversas = collection(
      contexto.firestore(),
      'empresas/empresa-acesso/conversas',
    );
    expect((await assertSucceeds(getDocs(conversas))).size).toBe(1);
    await assertFails(
      getDocs(collection(contexto.firestore(), 'empresas/outra/conversas')),
    );
    await assertFails(
      setDoc(doc(conversas, 'conversa-acesso'), { estado: 'encerrada' }),
    );
    for (const contextoBloqueado of [
      ambiente.authenticatedContext('provisoria', {
        ...gestor,
        trocarSenha: true,
      }),
      ambiente.authenticatedContext('outra-empresa', {
        ...gestor,
        empresaId: 'outra',
      }),
      ambiente.authenticatedContext('atendente', {
        ...gestor,
        papel: 'atendente',
      }),
      ambiente.authenticatedContext('equipe-telos', {
        papel: 'equipeTelos',
        trocarSenha: false,
      }),
      ambiente.unauthenticatedContext(),
    ]) {
      await assertFails(
        getDoc(
          doc(contextoBloqueado.firestore(), conversas.path, 'conversa-acesso'),
        ),
      );
    }
  } finally {
    await ambiente.cleanup();
  }
}, 20_000);
