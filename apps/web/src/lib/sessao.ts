import { claimsFirebaseSchema } from '@telos/contracts';
import type { User } from 'firebase/auth';

export async function consultarSessao(usuario: User, signal: AbortSignal) {
  const url = process.env.NEXT_PUBLIC_API_URL;
  if (!url) throw new Error('API indisponível.');
  const token = await usuario.getIdToken();
  const resposta = await fetch(new URL('/acesso/sessao', url), {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    cache: 'no-store',
  });
  if (!resposta.ok) throw new Error('Acesso à Central indisponível.');
  const claims: unknown = await resposta.json();
  return claimsFirebaseSchema.parse(claims);
}
