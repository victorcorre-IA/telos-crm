import type { Conversa, PapelAtendente } from '@telos/contracts';

export type AtorConversa = {
  uid: string;
  papel: PapelAtendente;
  revisaoAcesso: number;
};
type Resumo = Pick<Conversa, 'estado' | 'donoId' | 'revisao'>;

export function estaNaFila(conversa: Resumo) {
  return conversa.estado === 'aguardandoHumano' && conversa.donoId === null;
}

export function podeLerConversa(
  conversa: Resumo,
  ator: Pick<AtorConversa, 'uid' | 'papel'>,
) {
  return (
    ator.papel === 'gestor' ||
    conversa.donoId === ator.uid ||
    estaNaFila(conversa)
  );
}

export function decidirAssumir(
  conversa: Resumo,
  ator: Pick<AtorConversa, 'uid' | 'papel'>,
  esperado: Pick<Resumo, 'donoId' | 'revisao'>,
) {
  if (conversa.revisao !== esperado.revisao || conversa.estado === 'encerrada')
    return 'conflito';
  if (conversa.donoId === ator.uid && conversa.estado === 'comAtendente')
    return 'jaAssumiu';
  if (conversa.donoId !== esperado.donoId) return 'conflito';
  if (ator.papel !== 'gestor' && !estaNaFila(conversa)) return 'proibido';
  return 'assumir';
}

export function podeResponder(conversa: Resumo, uid: string) {
  return conversa.estado === 'comAtendente' && conversa.donoId === uid;
}
