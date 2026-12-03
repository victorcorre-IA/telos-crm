import { decidirDevolucao } from './devolucao-ao-rodizio.js';

const agora = new Date('2026-03-26T15:05:00.000Z');
const pedido = { eventId: 'prazo-1', revisao: 7, donoId: 'ana' };
const conversa = {
  estado: 'comAtendente' as const,
  revisao: 7,
  donoId: 'ana',
  devolucaoPendenteId: 'prazo-1',
  devolucoes: 1,
  exclusoesRodizio: [
    { uid: 'bruno', ate: new Date('2026-03-27T15:04:00.000Z') },
    { uid: 'carla', ate: new Date('2026-03-26T15:00:00.000Z') },
  ],
};

it('devolve a Conversa com exclusão de 24 horas e preserva exclusões ainda ativas', () => {
  expect(decidirDevolucao(conversa, pedido, agora)).toEqual({
    devolucoes: 2,
    exclusoesRodizio: [
      { uid: 'bruno', ate: new Date('2026-03-27T15:04:00.000Z') },
      { uid: 'ana', ate: new Date('2026-03-27T15:05:00.000Z') },
    ],
  });
});

it.each([
  { devolucaoPendenteId: null },
  { devolucaoPendenteId: 'outro-prazo' },
  { revisao: 8 },
  { donoId: 'bruno' },
  { devolucoes: 2 },
  { estado: 'encerrada' as const },
])(
  'ignora pedido vencido, atendido ou fora do limite quando muda %j',
  (alteracao) => {
    expect(
      decidirDevolucao({ ...conversa, ...alteracao }, pedido, agora),
    ).toBeNull();
  },
);
