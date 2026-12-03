import { proximaTentativa } from './sem-elegivel.js';

it('agenda cinco novas tentativas com 60 segundos de intervalo e alerta na última', () => {
  const agora = new Date('2026-03-26T15:00:00.000Z');
  expect(proximaTentativa(0, agora)).toEqual({
    tentativa: 1,
    distribuicaoPendenteEm: new Date('2026-03-26T15:01:00.000Z'),
  });
  expect(proximaTentativa(4, agora)).toEqual({
    tentativa: 5,
    distribuicaoPendenteEm: new Date('2026-03-26T15:01:00.000Z'),
  });
  expect(proximaTentativa(5, agora)).toBeNull();
});
