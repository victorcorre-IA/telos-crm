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
const usarIa = process.argv.includes('--ia');
const testarDevolucao = process.argv.includes('--devolucao');
const cenario = usarIa ? 'ia' : testarDevolucao ? 'devolucao' : 'distribuicao';
const chaveDaLinha = usarIa || testarDevolucao ? cenario : 'dist';
const sessaoWaha = 'telos-' + chaveDaLinha + '-';
const tokenWaha = 'token-publico-' + chaveDaLinha + '-';
const empresaId = 'empresa-' + cenario + '-demo';
const senha = 'Telos-demo-123!';
const contas = [
  {
    uid: cenario + '-gestor-demo',
    email: 'gestora.' + cenario + '@telos.example',
    nome: 'Helena Martins',
    papel: 'gestor',
  },
  {
    uid: cenario + '-ana-demo',
    email: 'ana.' + cenario + '@telos.example',
    nome: 'Ana Souza',
    papel: 'atendente',
  },
  {
    uid: cenario + '-bruno-demo',
    email: 'bruno.' + cenario + '@telos.example',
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
      nome: usarIa
        ? 'Pré-atendimento de demonstração'
        : 'Distribuição de demonstração',
      ...(usarIa && {
        ia: {
          turnosAtivos: true,
          enviosAtivos: process.env.TELOS_DEMO_IA_ENVIOS === '1',
        },
      }),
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
  for (const letra of usarIa || testarDevolucao ? ['a'] : ['a', 'b']) {
    const linhaId = 'linha-' + cenario + '-' + letra;
    batch.set(
      empresa.collection('linhas').doc(linhaId),
      {
        nome: letra === 'a' ? 'Linha principal' : 'Segunda Linha',
        telefone: letra === 'a' ? '550000000021' : '550000000022',
        wahaServidor: 'http://127.0.0.1:3004',
        wahaSessao: sessaoWaha + letra,
        status: 'ativa',
      },
      { merge: true },
    );
    const tokenHash = createHash('sha256')
      .update(tokenWaha + letra)
      .digest('hex');
    batch.set(db.collection('webhooksWaha').doc(tokenHash), {
      empresaId,
      linhaId,
    });
  }
  await batch.commit();
  process.stdout.write(
    'Empresa, Gestora, Atendentes e Linhas de demonstração disponíveis.\n',
  );
} finally {
  await deleteApp(app);
}
