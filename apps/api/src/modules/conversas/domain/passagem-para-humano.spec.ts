import { decidirPassagem } from './passagem-para-humano.js';

const agora = new Date('2026-12-03T18:30:00Z');
const pedido = { eventId: 'passagem-123', revisao: 6 };
const conversa = {
  estado: 'iaAtendendo' as const,
  revisao: 6,
  donoId: null,
  passagemPendenteId: 'passagem-123',
  aguardandoDesde: agora,
};

it('coloca a Conversa na Fila, pede Distribuição e prevê aviso', () => {
  expect(decidirPassagem(conversa, pedido, { optOut: false })).toEqual({
    estado: 'aguardandoHumano',
    solicitarDistribuicao: true,
    avisar: true,
  });
});

it('preserva o Dono da conversa e veta avisos quando há Opt-out', () => {
  expect(
    decidirPassagem(
      { ...conversa, estado: 'comAtendente', donoId: 'ana' },
      pedido,
      { optOut: true },
    ),
  ).toEqual({
    estado: 'comAtendente',
    solicitarDistribuicao: false,
    avisar: false,
  });
});

it('preserva a tentativa de Distribuição vigente e evita avisar duas vezes no mesmo Atendimento', () => {
  expect(
    decidirPassagem(
      {
        ...conversa,
        estado: 'aguardandoHumano',
        passagemId: 'anterior',
        distribuicaoSolicitadaNaRevisao: 6,
        distribuicaoPedidoId: 'pedido-vigente',
      },
      pedido,
      { optOut: false },
    ),
  ).toEqual({
    estado: 'aguardandoHumano',
    solicitarDistribuicao: false,
    avisar: false,
  });
});

it('descarta pedidos de outra Revisão do atendimento ou de outra Passagem', () => {
  expect(
    decidirPassagem({ ...conversa, revisao: 7 }, pedido, { optOut: false }),
  ).toBeNull();
  expect(
    decidirPassagem({ ...conversa, passagemPendenteId: null }, pedido, {
      optOut: false,
    }),
  ).toBeNull();
});
