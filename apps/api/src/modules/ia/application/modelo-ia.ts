import type { MensagemContextoIa, TokensIa } from '@telos/contracts';

export const MODELO_IA = Symbol('MODELO_IA');

export interface ModeloIa {
  readonly id: string;
  gerar(
    prompt: string,
    mensagens: readonly MensagemContextoIa[],
    sinal: AbortSignal,
  ): Promise<{ saida: unknown; tokens?: TokensIa }>;
}
