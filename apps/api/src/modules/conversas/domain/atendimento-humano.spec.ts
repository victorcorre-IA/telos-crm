import { decidirAssumir, podeLerConversa } from './atendimento-humano.js';
import { identificarOptOut, proximaJanelaDeEnvio } from './politica-envio.js';

describe('Atendimento humano', () => {
  it('permite ao Atendente assumir uma Conversa da Fila e mantém a Revisão do atendimento', () => {
    expect(
      decidirAssumir(
        { estado: 'aguardandoHumano', donoId: null, revisao: 4 },
        { uid: 'lia', papel: 'atendente' },
        { donoId: null, revisao: 4 },
      ),
    ).toBe('assumir');
  });

  it('detecta a disputa e permite ao Gestor assumir uma Conversa já atribuída que ele visualizou', () => {
    const conversa = {
      estado: 'comAtendente' as const,
      donoId: 'lia',
      revisao: 4,
    };
    const gestor = { uid: 'ivo', papel: 'gestor' as const };
    expect(decidirAssumir(conversa, gestor, { donoId: null, revisao: 4 })).toBe(
      'conflito',
    );
    expect(
      decidirAssumir(conversa, gestor, { donoId: 'lia', revisao: 3 }),
    ).toBe('conflito');
    expect(
      decidirAssumir(conversa, gestor, { donoId: 'lia', revisao: 4 }),
    ).toBe('assumir');
    expect(
      decidirAssumir(
        conversa,
        { ...gestor, papel: 'atendente' },
        { donoId: 'lia', revisao: 4 },
      ),
    ).toBe('proibido');
    expect(podeLerConversa(conversa, { uid: 'ivo', papel: 'atendente' })).toBe(
      false,
    );
    expect(podeLerConversa(conversa, { uid: 'lia', papel: 'atendente' })).toBe(
      true,
    );
  });
});

describe('Política de envio', () => {
  it('reconhece o Opt-out inequívoco com acentos, cortesia e pontuação', () => {
    expect(
      identificarOptOut('Por favor, NÃO quero mais receber mensagens.'),
    ).toBe(true);
    expect(identificarOptOut('Pare de me enviar mensagens, por favor!')).toBe(
      true,
    );
    expect(
      identificarOptOut('Não quero receber mensagens sobre este pedido'),
    ).toBe(false);
    expect(identificarOptOut('Não pare de me enviar mensagens')).toBe(false);
    expect(identificarOptOut('Gostaria de cancelar meu pedido')).toBe(false);
  });

  it('abre às 7h e fecha às 22h no fuso da Empresa, inclusive com mudança de offset', () => {
    expect(
      proximaJanelaDeEnvio(
        new Date('2026-12-03T09:59:59Z'),
        'America/Sao_Paulo',
      ).toISOString(),
    ).toBe('2026-12-03T10:00:00.000Z');
    expect(
      proximaJanelaDeEnvio(
        new Date('2026-12-03T10:00:00Z'),
        'America/Sao_Paulo',
      ).toISOString(),
    ).toBe('2026-12-03T10:00:00.000Z');
    expect(
      proximaJanelaDeEnvio(
        new Date('2026-12-04T01:00:00Z'),
        'America/Sao_Paulo',
      ).toISOString(),
    ).toBe('2026-12-04T10:00:00.000Z');
    expect(
      proximaJanelaDeEnvio(
        new Date('2026-03-08T04:00:00Z'),
        'America/New_York',
      ).toISOString(),
    ).toBe('2026-03-08T11:00:00.000Z');
  });
});
