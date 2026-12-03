import type { AtendimentoNaConversa } from '@telos/contracts';

type Entrada = Pick<AtendimentoNaConversa, 'ultimaMensagem'> & {
  atendimentoId: string;
};

export function receberMensagem(
  atual: AtendimentoNaConversa | null,
  { atendimentoId, ultimaMensagem }: Entrada,
): AtendimentoNaConversa {
  if (!atual || atual.estado === 'encerrada') {
    return {
      estado: 'aguardandoHumano',
      donoId: null,
      revisao: atual ? atual.revisao + 1 : 0,
      atendimentoAtualId: atendimentoId,
      ultimaMensagem,
      naoLidas: 1,
      aguardandoDesde: ultimaMensagem.enviadaEm,
    };
  }

  return {
    ...atual,
    ultimaMensagem:
      ultimaMensagem.enviadaEm >= atual.ultimaMensagem.enviadaEm
        ? ultimaMensagem
        : atual.ultimaMensagem,
    naoLidas: atual.naoLidas + 1,
    aguardandoDesde:
      atual.aguardandoDesde && atual.aguardandoDesde < ultimaMensagem.enviadaEm
        ? atual.aguardandoDesde
        : ultimaMensagem.enviadaEm,
  };
}
