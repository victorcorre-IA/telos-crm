import { janelaDaRajada } from './rajada.js';

const em = (segundos: number) =>
  new Date(Date.UTC(2026, 11, 3, 12, 0, segundos));
const aberta = { abertaEm: em(0), fechaEm: em(8), revisao: 3 };

it('abre por 8 segundos e prolonga a janela a partir da última chegada', () => {
  expect(janelaDaRajada(null, 3, em(0))).toEqual({
    abertaEm: em(0),
    fechaEm: em(8),
    continua: false,
  });
  expect(janelaDaRajada(aberta, 3, em(6))).toEqual({
    abertaEm: em(0),
    fechaEm: em(14),
    continua: true,
  });
});

it('limita a Rajada a 45 segundos e abre outra no limite ou após mudar a Revisão do atendimento', () => {
  expect(janelaDaRajada({ ...aberta, fechaEm: em(43) }, 3, em(41))).toEqual({
    abertaEm: em(0),
    fechaEm: em(45),
    continua: true,
  });
  expect(janelaDaRajada({ ...aberta, fechaEm: em(45) }, 3, em(45))).toEqual({
    abertaEm: em(45),
    fechaEm: em(53),
    continua: false,
  });
  expect(janelaDaRajada(aberta, 4, em(4))).toEqual({
    abertaEm: em(4),
    fechaEm: em(12),
    continua: false,
  });
});

it('preserva o prazo quando um recebimento concorrente com horário anterior grava depois', () => {
  expect(janelaDaRajada({ ...aberta, fechaEm: em(14) }, 3, em(5))).toEqual({
    abertaEm: em(0),
    fechaEm: em(14),
    continua: true,
  });
});
