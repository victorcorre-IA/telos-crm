import { receberMensagem } from './receber-mensagem.js';

const primeira = {
  mensagemId: 'msg-1',
  texto: 'Olá',
  enviadaEm: new Date('2026-12-03T12:00Z'),
};
const segunda = {
  mensagemId: 'msg-2',
  texto: 'Tudo bem?',
  enviadaEm: new Date('2026-12-03T12:01Z'),
};
const abrir = { atendimentoId: 'atendimento-0', ultimaMensagem: primeira };

describe('Receber mensagem', () => {
  it('abre uma Conversa aguardando humano e conta a primeira mensagem', () => {
    expect(receberMensagem(null, abrir)).toEqual({
      estado: 'aguardandoHumano',
      donoId: null,
      revisao: 0,
      atendimentoAtualId: 'atendimento-0',
      ultimaMensagem: primeira,
      naoLidas: 1,
      aguardandoDesde: primeira.enviadaEm,
    });
  });

  it('conta mensagem atrasada sem substituir a última mensagem da Conversa', () => {
    const atual = receberMensagem(null, { ...abrir, ultimaMensagem: segunda });
    expect(receberMensagem(atual, abrir)).toMatchObject({
      ultimaMensagem: segunda,
      naoLidas: 2,
      aguardandoDesde: primeira.enviadaEm,
    });
  });

  it('reabre uma Conversa Encerrada em um novo Atendimento', () => {
    const atual = {
      ...receberMensagem(null, abrir),
      estado: 'encerrada' as const,
      revisao: 1,
      donoId: 'antigo',
    };
    expect(
      receberMensagem(atual, {
        atendimentoId: 'novo',
        ultimaMensagem: segunda,
      }),
    ).toMatchObject({
      estado: 'aguardandoHumano',
      revisao: 2,
      donoId: null,
      atendimentoAtualId: 'novo',
      aguardandoDesde: segunda.enviadaEm,
    });
  });
});
