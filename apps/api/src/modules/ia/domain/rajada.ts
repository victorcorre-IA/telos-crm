type Janela = { abertaEm: Date; fechaEm: Date; revisao: number };
const intervaloMs = 8_000;
const tetoMs = 45_000;

export function janelaDaRajada(
  atual: Janela | null,
  revisao: number,
  recebidaEm: Date,
) {
  const fechamento = recebidaEm.getTime() + intervaloMs;
  if (!atual || atual.revisao !== revisao || recebidaEm >= atual.fechaEm) {
    return {
      abertaEm: recebidaEm,
      fechaEm: new Date(fechamento),
      continua: false,
    };
  }
  return {
    abertaEm: atual.abertaEm,
    fechaEm: new Date(
      Math.min(
        atual.abertaEm.getTime() + tetoMs,
        Math.max(fechamento, atual.fechaEm.getTime()),
      ),
    ),
    continua: true,
  };
}
