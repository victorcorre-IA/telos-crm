import { decidirDistribuicao, dentroDaJornada } from './distribuir.js';

const agora = new Date('2026-12-03T13:30:00Z');
const fuso = 'America/Sao_Paulo';
const jornada = [{ dia: 4, inicio: '09:00', fim: '18:00' }];
const antigo = {
  uid: 'ana',
  ativo: true,
  primeiroAcessoEm: new Date(0),
  plantao: true,
  jornada,
  capacidade: 5,
  conversasAbertas: 0,
  revisaoAcesso: 0,
  ultimaAtribuicaoEm: null,
};
const dono = { ...antigo, uid: 'bruno', ultimaAtribuicaoEm: agora };
const ambos = new Map([
  ['ana', new Set([0])],
  ['bruno', new Set([0])],
]);

describe('Distribuição', () => {
  it('prefere o Dono da carteira Elegível mesmo quando outro Atendente recebeu há mais tempo', () => {
    expect(
      decidirDistribuicao('bruno', [antigo, dono], ambos, agora, fuso),
    ).toEqual({ uid: 'bruno', criterio: 'carteira' });
  });

  it('envia a Carteira de leads ao Rodízio e desempata de forma estável', () => {
    expect(
      decidirDistribuicao(
        null,
        [{ ...dono, ultimaAtribuicaoEm: null }, antigo],
        ambos,
        agora,
        fuso,
      ),
    ).toEqual({ uid: 'ana', criterio: 'rodizio' });
  });

  it('cai para o Rodízio quando o Dono da carteira está offline, fora do Plantão, da Jornada ou da Capacidade', () => {
    const soAna = new Map([['ana', new Set([0])]]);
    expect(
      decidirDistribuicao('bruno', [antigo, dono], soAna, agora, fuso),
    ).toEqual({ uid: 'ana', criterio: 'rodizio' });
    for (const perfil of [
      { ...dono, plantao: false },
      { ...dono, jornada: [] },
      { ...dono, conversasAbertas: 5 },
      { ...dono, ativo: false },
      { ...dono, primeiroAcessoEm: null },
      { ...dono, revisaoAcesso: 1 },
    ]) {
      expect(
        decidirDistribuicao('bruno', [perfil, antigo], ambos, agora, fuso),
      ).toEqual({ uid: 'ana', criterio: 'rodizio' });
    }
  });

  it('deixa a Conversa na Fila sem Atendente Elegível', () => {
    expect(
      decidirDistribuicao(null, [antigo, dono], new Map(), agora, fuso),
    ).toBeNull();
  });

  it('exclui o antigo Dono da conversa até o instante de expiração', () => {
    const exclusao = [{ uid: 'bruno', ate: new Date('2026-12-03T13:31:00Z') }];
    expect(
      decidirDistribuicao(
        'bruno',
        [antigo, dono],
        ambos,
        agora,
        fuso,
        exclusao,
      ),
    ).toEqual({ uid: 'ana', criterio: 'rodizio' });
    expect(
      decidirDistribuicao(
        'bruno',
        [antigo, dono],
        ambos,
        new Date('2026-12-03T13:31:00Z'),
        fuso,
        exclusao,
      ),
    ).toEqual({ uid: 'bruno', criterio: 'carteira' });
  });

  it('avalia a Jornada no fuso da Empresa e respeita o fim exclusivo de um Plantão noturno', () => {
    const noturna = [{ dia: 4, inicio: '22:00', fim: '06:00' }];
    expect(
      dentroDaJornada(noturna, new Date('2026-12-04T01:00:00Z'), fuso),
    ).toBe(true);
    expect(
      dentroDaJornada(noturna, new Date('2026-12-04T08:59:00Z'), fuso),
    ).toBe(true);
    expect(
      dentroDaJornada(noturna, new Date('2026-12-04T09:00:00Z'), fuso),
    ).toBe(false);
  });
});
