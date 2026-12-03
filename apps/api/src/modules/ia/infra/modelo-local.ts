import type { ModeloIa } from '../application/modelo-ia.js';

export const modeloLocal: ModeloIa = {
  id: 'modelo-local',
  async gerar() {
    return {
      saida: {
        decisao: 'responder',
        resposta: 'Posso ajudar com a entrega. Qual é o número do pedido?',
        resumo:
          'O Contato pediu ajuda e o próximo passo é confirmar o número do pedido.',
      },
    };
  },
};
