import { vertexAI } from '@genkit-ai/google-genai';
import { genkit } from 'genkit';
import { tokensIaSchema } from '@telos/contracts';
import type { ModeloIa } from '../application/modelo-ia.js';

export function modeloVertex(
  projectId: string,
  location: string,
  id: string,
): ModeloIa {
  const ai = genkit({ plugins: [vertexAI({ projectId, location })] });
  return {
    id,
    async gerar(prompt, mensagens, abortSignal) {
      const resposta = await ai.generate({
        model: vertexAI.model(id),
        system: prompt,
        prompt: JSON.stringify(mensagens),
        output: { format: 'json' },
        config: { maxOutputTokens: 650, temperature: 0.2 },
        abortSignal,
      });
      const entrada = resposta.usage?.inputTokens;
      const saidaTokens = resposta.usage?.outputTokens;
      const tokens = tokensIaSchema.safeParse({
        ...(entrada != null && { entrada }),
        ...(saidaTokens != null && { saida: saidaTokens }),
      });
      let saida: unknown;
      try {
        saida = resposta.output;
      } catch {
        saida = null;
      }
      return { saida, ...(tokens.success && { tokens: tokens.data }) };
    },
  };
}
