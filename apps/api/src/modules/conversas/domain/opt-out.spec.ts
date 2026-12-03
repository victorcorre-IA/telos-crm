import { classificarOptOut } from './politica-envio.js';

it.each([
  ['Não quero mais receber mensagens.', 'inequivoco'],
  ['Por enquanto, prefiro que não me mandem mensagens.', 'ambiguo'],
  ['Não quero mais receber mensagens sobre promoções.', 'ambiguo'],
  ['Vocês podem parar de mandar mensagens por um tempo?', 'ambiguo'],
  ['Parem com essas mensagens.', 'ambiguo'],
  ['Não quero cancelar meu pedido.', null],
  ['Não quero receber o pedido depois das 18h.', null],
  [
    'Não quero mais receber mensagens de propaganda. Quero saber da entrega.',
    'ambiguo',
  ],
])('classifica %j como %j', (texto, esperado) => {
  expect(classificarOptOut(texto)).toBe(esperado);
});
