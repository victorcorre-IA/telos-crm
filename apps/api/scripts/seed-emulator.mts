import { createHash } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.FIREBASE_PROJECT_ID;
if (
  projectId !== 'demo-telos' ||
  !process.env.FIRESTORE_EMULATOR_HOST ||
  !process.env.FIREBASE_AUTH_EMULATOR_HOST
) {
  throw new Error('O seed exige os emuladores do projeto demo-telos.');
}

const app = initializeApp({ projectId });
try {
  const auth = getAuth(app);
  const firestore = getFirestore(app);
  const empresaId = 'empresa-demo';
  const linhaId = 'linha-demo';
  const uid = 'gestor-demo';
  const email = 'gestor@telos.example';
  const senha = 'Telos-demo-123!';
  const token = 'token-publico-da-linha-demo';
  const papel = 'gestor';

  async function garantirIdentidade(id: string, endereco: string) {
    try {
      await auth.createUser({ uid: id, email: endereco, password: senha });
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !('code' in error) ||
        error.code !== 'auth/uid-already-exists'
      )
        throw error;
    }
  }

  const equipeUid = 'equipe-telos-demo';
  const equipeEmail = 'equipe@telos.example';
  await garantirIdentidade(equipeUid, equipeEmail);
  await auth.setCustomUserClaims(equipeUid, {
    papel: 'equipeTelos',
    trocarSenha: false,
  });
  await garantirIdentidade(uid, email);
  const gestorAuth = await auth.getUser(uid);
  if (!gestorAuth.customClaims)
    await auth.setCustomUserClaims(uid, {
      empresaId,
      papel,
      trocarSenha: false,
    });

  const atendenteUid = 'atendente-demo';
  const atendenteEmail = 'atendente@telos.example';
  await garantirIdentidade(atendenteUid, atendenteEmail);
  if (!(await auth.getUser(atendenteUid)).customClaims) {
    await auth.setCustomUserClaims(atendenteUid, {
      empresaId,
      papel: 'atendente',
      trocarSenha: false,
    });
  }

  const empresa = firestore.collection('empresas').doc(empresaId);
  const equipeTelos = firestore.collection('equipeTelos').doc(equipeUid);
  const gestor = empresa.collection('atendentes').doc(uid);
  const atendente = empresa.collection('atendentes').doc(atendenteUid);
  const linha = empresa.collection('linhas').doc(linhaId);
  const webhook = firestore
    .collection('webhooksWaha')
    .doc(createHash('sha256').update(token).digest('hex'));
  await firestore.runTransaction(async (transaction) => {
    const [perfil, equipe, operador, empresaAtual, linhaAtual] =
      await transaction.getAll(gestor, equipeTelos, atendente, empresa, linha);
    if (!operador.exists) {
      transaction.create(atendente, {
        nome: 'Atendente de demonstração',
        email: atendenteEmail,
        papel: 'atendente',
        ativo: true,
        primeiroAcessoEm: new Date(),
        conversasAbertas: 0,
      });
    }
    if (!equipe.exists) {
      transaction.create(equipeTelos, {
        nome: 'Equipe Telos de demonstração',
        email: equipeEmail,
        ativo: true,
      });
    }
    transaction.set(
      empresa,
      {
        nome: 'Empresa de demonstração',
        fuso:
          process.env.TELOS_DEMO_FUSO ??
          empresaAtual.get('fuso') ??
          'America/Sao_Paulo',
        status: 'ativa',
      },
      { merge: true },
    );
    if (!perfil.exists) {
      transaction.create(gestor, {
        nome: 'Gestor de demonstração',
        email,
        papel,
        ativo: true,
        primeiroAcessoEm: new Date(),
      });
    }
    transaction.set(
      linha,
      {
        nome: 'Linha de demonstração',
        telefone: '550000000001',
        wahaServidor:
          process.env.TELOS_WAHA_URL ??
          linhaAtual.get('wahaServidor') ??
          'http://127.0.0.1:3002',
        wahaSessao: 'telos-local',
        status: 'ativa',
      },
      { merge: true },
    );
    transaction.set(webhook, { empresaId, linhaId });
  });
  process.stdout.write(
    'Empresa, Linha, Gestor, Atendente e Equipe Telos disponíveis no emulador.\n',
  );
} finally {
  await deleteApp(app);
}
