import { createHash } from 'node:crypto';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.FIREBASE_PROJECT_ID;
if (
  projectId !== 'demo-telos' ||
  !process.env.FIRESTORE_EMULATOR_HOST ||
  !process.env.FIREBASE_AUTH_EMULATOR_HOST ||
  !process.env.FIREBASE_DATABASE_EMULATOR_HOST
) {
  throw new Error(
    'O seed da Distribuição exige os emuladores do projeto demo-telos.',
  );
}
const app = initializeApp({ projectId });
const empresaId = 'empresa-distribuicao-demo';
const senha = 'Telos-demo-123!';
const contas = [
  {
    uid: 'distribuicao-gestor-demo',
    email: 'gestora.distribuicao@telos.example',
    nome: 'Helena Martins',
    papel: 'gestor',
  },
  {
    uid: 'distribuicao-ana-demo',
    email: 'ana.distribuicao@telos.example',
    nome: 'Ana Souza',
    papel: 'atendente',
  },
  {
    uid: 'distribuicao-bruno-demo',
    email: 'bruno.distribuicao@telos.example',
    nome: 'Bruno Lima',
    papel: 'atendente',
  },
] as const;

try {
  const auth = getAuth(app);
  const db = getFirestore(app);
  const empresa = db.collection('empresas').doc(empresaId);
  await empresa.set(
    {
      nome: 'Distribuição de demonstração',
      fuso: process.env.TELOS_DEMO_FUSO ?? 'America/Sao_Paulo',
      status: 'ativa',
    },
    { merge: true },
  );

  for (const { uid, email, nome, papel } of contas) {
    try {
      const usuario = await auth.createUser({
        uid,
        email,
        password: senha,
        displayName: nome,
      });
      await auth.setCustomUserClaims(usuario.uid, {
        empresaId,
        papel,
        trocarSenha: false,
      });
    } catch (erro) {
      if (
        !(erro instanceof Error) ||
        !('code' in erro) ||
        erro.code !== 'auth/uid-already-exists'
      )
        throw erro;
      const usuario = await auth.getUser(uid);
      if (!usuario.customClaims)
        await auth.setCustomUserClaims(uid, {
          empresaId,
          papel,
          trocarSenha: false,
        });
    }
    const perfil = empresa.collection('atendentes').doc(uid);
    await db.runTransaction(async (transaction) => {
      if ((await transaction.get(perfil)).exists) return;
      transaction.create(perfil, {
        nome,
        email,
        papel,
        ativo: true,
        primeiroAcessoEm: new Date(),
        conversasAbertas: 0,
        capacidade: 5,
        plantao: false,
        jornada: Array.from({ length: 7 }, (_, indice) => ({
          dia: indice + 1,
          inicio: '00:00',
          fim: '23:59',
        })),
      });
    });
  }
  const batch = db.batch();
  for (const letra of ['a', 'b']) {
    const linhaId = 'linha-distribuicao-' + letra;
    batch.set(
      empresa.collection('linhas').doc(linhaId),
      {
        nome: letra === 'a' ? 'Linha principal' : 'Segunda Linha',
        telefone: letra === 'a' ? '550000000021' : '550000000022',
        wahaServidor: 'http://127.0.0.1:3004',
        wahaSessao: 'telos-dist-' + letra,
        status: 'ativa',
      },
      { merge: true },
    );
    const tokenHash = createHash('sha256')
      .update('token-publico-dist-' + letra)
      .digest('hex');
    batch.set(db.collection('webhooksWaha').doc(tokenHash), {
      empresaId,
      linhaId,
    });
  }
  await batch.commit();
  process.stdout.write(
    'Empresa, Gestora, dois Atendentes e duas Linhas de demonstração disponíveis.\n',
  );
} finally {
  await deleteApp(app);
}
