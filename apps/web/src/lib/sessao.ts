import { claimsFirebaseSchema, erroApiSchema, type ClaimsFirebase } from '@telos/contracts';
import type { User } from 'firebase/auth';

export class ErroApi extends Error {
  constructor(readonly status: number, readonly codigo?: string, mensagem = 'Não foi possível concluir a operação.') {
    super(mensagem);
  }
}

export async function chamarApi(usuario: User, caminho: string, opcoes: RequestInit = {}) {
  const url = process.env.NEXT_PUBLIC_API_URL;
  if (!url) throw new Error('API indisponível.');
  const cabecalhos = new Headers(opcoes.headers);
  cabecalhos.set('Authorization', 'Bearer ' + await usuario.getIdToken());
  if (opcoes.body) cabecalhos.set('Content-Type', 'application/json');
  const prazo = AbortSignal.timeout(15_000);
  const resposta = await fetch(new URL(caminho, url), {
    ...opcoes,
    headers: cabecalhos,
    signal: opcoes.signal ? AbortSignal.any([opcoes.signal, prazo]) : prazo,
    cache: 'no-store',
  });
  if (!resposta.ok) {
    const detalhes = erroApiSchema.safeParse(await resposta.json().catch(() => null));
    throw new ErroApi(resposta.status, detalhes.data?.codigo, detalhes.data?.message);
  }
  return resposta;
}

export async function consultarSessao(usuario: User, signal?: AbortSignal) {
  const resposta = await chamarApi(usuario, '/acesso/sessao', { signal });
  return claimsFirebaseSchema.parse(await resposta.json());
}

export function destinoSessao(sessao: ClaimsFirebase) {
  return sessao.papel === 'equipeTelos' ? '/contas' : '/central';
}

export function senhaProvisoriaPendente(erro: unknown) {
  return erro instanceof ErroApi && erro.codigo === 'SENHA_PROVISORIA';
}
