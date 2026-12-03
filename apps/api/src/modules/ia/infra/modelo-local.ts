import type { ModeloIa } from '../application/modelo-ia.js';

export const modeloLocal: ModeloIa = {
  id: 'modelo-local',
  async gerar(_prompt, mensagens) {
    if (
      mensagens.some(({ texto }) =>
        /\b(?:atendente|pessoa da equipe|falar com um humano)\b/iu.test(texto),
      )
    ) {
      return {
        saida: {
          decisao: 'passagemParaHumano',
          resposta: '',
          resumo:
            'O Contato pediu que uma pessoa da equipe acompanhe o atendimento.',
        },
      };
    }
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
