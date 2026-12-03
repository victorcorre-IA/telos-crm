import type { Conversa, Jornada, PerfilAtendente } from '@telos/contracts';
import { DateTime } from 'luxon';

type Candidato = Pick<
  PerfilAtendente,
  | 'ativo'
  | 'primeiroAcessoEm'
  | 'plantao'
  | 'jornada'
  | 'capacidade'
  | 'conversasAbertas'
  | 'revisaoAcesso'
  | 'ultimaAtribuicaoEm'
> & { uid: string };
export type Presencas = ReadonlyMap<string, ReadonlySet<number>>;

function dentroDosPeriodos(jornada: Jornada, local: DateTime) {
  const hora = local.toFormat('HH:mm');
  const hoje = local.weekday;
  const ontem = hoje === 1 ? 7 : hoje - 1;

  return jornada.some(({ dia, inicio, fim }) => {
    if (inicio < fim) return dia === hoje && inicio <= hora && hora < fim;
    return (dia === hoje && inicio <= hora) || (dia === ontem && hora < fim);
  });
}

function noFuso(agora: Date, fuso: string) {
  const local = DateTime.fromJSDate(agora, { zone: fuso });
  if (!local.isValid) throw new Error('Fuso da Empresa inválido.');
  return local;
}

export function dentroDaJornada(jornada: Jornada, agora: Date, fuso: string) {
  return dentroDosPeriodos(jornada, noFuso(agora, fuso));
}

export function presente(
  presencas: Presencas,
  uid: string,
  revisaoAcesso: number,
) {
  return presencas.get(uid)?.has(revisaoAcesso) ?? false;
}

export function decidirDistribuicao(
  donoCarteiraId: string | null,
  candidatos: readonly Candidato[],
  presencas: Presencas,
  agora: Date,
  fuso: string,
  exclusoes: Conversa['exclusoesRodizio'] = [],
) {
  const local = noFuso(agora, fuso);
  const elegiveis = candidatos.filter(
    (pessoa) =>
      pessoa.ativo &&
      pessoa.primeiroAcessoEm &&
      pessoa.plantao &&
      pessoa.conversasAbertas < pessoa.capacidade &&
      !exclusoes.some(({ uid, ate }) => uid === pessoa.uid && ate > agora) &&
      presente(presencas, pessoa.uid, pessoa.revisaoAcesso) &&
      dentroDosPeriodos(pessoa.jornada, local),
  );
  const dono = elegiveis.find(({ uid }) => uid === donoCarteiraId);
  if (dono) return { uid: dono.uid, criterio: 'carteira' as const };

  elegiveis.sort((a, b) => {
    const primeira = a.ultimaAtribuicaoEm?.getTime() ?? -Infinity;
    const segunda = b.ultimaAtribuicaoEm?.getTime() ?? -Infinity;
    if (primeira !== segunda) return primeira - segunda;
    return a.uid < b.uid ? -1 : a.uid === b.uid ? 0 : 1;
  });
  return elegiveis[0]
    ? { uid: elegiveis[0].uid, criterio: 'rodizio' as const }
    : null;
}
