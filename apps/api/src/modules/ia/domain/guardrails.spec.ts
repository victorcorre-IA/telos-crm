import { avaliarEnvioIa, motivoParaIgnorarTurno } from './guardrails.js';

const agora = new Date('2026-12-03T12:15:00.000Z');
const disponivel = {
  revisao: 4,
  donoId: null,
  estado: 'aguardandoHumano' as const,
};
const contato = { optOut: false, forcaHumano: false };

it('verifica a Revisão do atendimento, Opt-out, Contato bloqueado e as três Travas do bot', () => {
  expect(motivoParaIgnorarTurno(disponivel, contato, 4, agora)).toBeNull();
  expect(motivoParaIgnorarTurno(disponivel, contato, 3, agora)).toBe(
    'revisaoAlterada',
  );
  expect(
    motivoParaIgnorarTurno(disponivel, { ...contato, optOut: true }, 4, agora),
  ).toBe('optOut');
  expect(
    motivoParaIgnorarTurno(
      disponivel,
      { ...contato, bloqueado: true },
      4,
      agora,
    ),
  ).toBe('contatoBloqueado');
  expect(
    motivoParaIgnorarTurno(
      disponivel,
      { ...contato, forcaHumano: true },
      4,
      agora,
    ),
  ).toBe('forcaHumano');
  expect(
    motivoParaIgnorarTurno(
      { ...disponivel, estado: 'comAtendente', donoId: 'ana' },
      contato,
      4,
      agora,
    ),
  ).toBe('donoDaConversa');
  expect(
    motivoParaIgnorarTurno(
      { ...disponivel, silenciadaAte: new Date('2026-12-03T12:16:00Z') },
      contato,
      4,
      agora,
    ),
  ).toBe('silencio');
  expect(
    motivoParaIgnorarTurno(
      { ...disponivel, silenciadaAte: agora },
      contato,
      4,
      agora,
    ),
  ).toBeNull();
});

it.each([
  ['', 'A resposta precisa ter texto.'],
  ['Veja https://exemplo.test/pedido', 'Remova links da resposta.'],
  [
    'Informe o código de verificação.',
    'Remova pedidos de senha, PIN ou código de verificação.',
  ],
  [
    'O reembolso já foi aprovado.',
    'Evite confirmar ações ou prometer resultados.',
  ],
])('veta %j e devolve um motivo para a IA reescrever', (texto, motivo) => {
  expect(avaliarEnvioIa(texto)).toEqual({ decisao: 'veto', motivo });
});

it('prepara o texto aprovado com o envio da IA desabilitado', () => {
  expect(
    avaliarEnvioIa('Posso ajudar com a entrega. Qual é o número do pedido?'),
  ).toEqual({ decisao: 'aprovada', motivo: 'envioDesabilitado' });
});
