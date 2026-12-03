import type { Contato, Conversa } from '@telos/contracts';

export function motivoParaIgnorarTurno(
  conversa: Pick<
    Conversa,
    'revisao' | 'donoId' | 'silenciadaAte' | 'estado' | 'passagemPendenteId'
  >,
  contato: Pick<Contato, 'optOut' | 'forcaHumano' | 'bloqueado'>,
  revisao: number,
  agora: Date,
) {
  if (conversa.revisao !== revisao || conversa.estado === 'encerrada')
    return 'revisaoAlterada';
  if (contato.optOut) return 'optOut';
  if (contato.bloqueado) return 'contatoBloqueado';
  if (contato.forcaHumano) return 'forcaHumano';
  if (conversa.passagemPendenteId) return 'passagemPendente';
  if (conversa.donoId !== null || conversa.estado === 'comAtendente')
    return 'donoDaConversa';
  if (conversa.silenciadaAte && conversa.silenciadaAte > agora)
    return 'silencio';
  return null;
}

const vetos = [
  {
    padrao: /(?:https?:\/\/|www\.|\b[\w-]+\.(?:com|net|org|app|br|io)\b)/iu,
    motivo: 'Remova links da resposta.',
  },
  {
    padrao:
      /\b(?:senha|pin|c[oó]digo de (?:verifica[cç][aã]o|seguran[cç]a))\b/iu,
    motivo: 'Remova pedidos de senha, PIN ou código de verificação.',
  },
  {
    padrao:
      /\b(?:j[aá] foi|garanto|garantimos|(?:foi|est[aá]) (?:confirmad[oa]|aprovad[oa]|cancelad[oa]|realizad[oa]))\b/iu,
    motivo: 'Evite confirmar ações ou prometer resultados.',
  },
];

export function avaliarEnvioIa(texto: string) {
  if (!texto.trim())
    return {
      decisao: 'veto' as const,
      motivo: 'A resposta precisa ter texto.',
    };
  const veto = vetos.find(({ padrao }) => padrao.test(texto));
  if (veto) return { decisao: 'veto' as const, motivo: veto.motivo };
  return { decisao: 'aprovada' as const, motivo: 'envioDesabilitado' };
}
