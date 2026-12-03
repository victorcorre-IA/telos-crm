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

  await auth
    .createUser({ uid, email, password: senha })
    .catch((error: unknown) => {
      if (
        !(error instanceof Error) ||
        !('code' in error) ||
        error.code !== 'auth/uid-already-exists'
      )
        throw error;
    });
  await auth.setCustomUserClaims(uid, { empresaId, papel, trocarSenha: false });

  const empresa = firestore.collection('empresas').doc(empresaId);
  const gestor = empresa.collection('atendentes').doc(uid);
  const linha = empresa.collection('linhas').doc(linhaId);
  const webhook = firestore
    .collection('webhooksWaha')
    .doc(createHash('sha256').update(token).digest('hex'));
  await firestore.runTransaction(async (transaction) => {
    const perfil = await transaction.get(gestor);
    transaction.set(
      empresa,
      {
        nome: 'Empresa de demonstração',
        fuso: 'America/Sao_Paulo',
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
        wahaServidor: 'http://127.0.0.1:3002',
        wahaSessao: 'telos-local',
        status: 'ativa',
      },
      { merge: true },
    );
    transaction.set(webhook, { empresaId, linhaId });
  });
  process.stdout.write('Empresa, Linha e Gestor disponíveis no emulador.\n');
} finally {
  await deleteApp(app);
}
