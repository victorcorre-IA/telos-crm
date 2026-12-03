export function proximaTentativa(
  tentativa: number,
  agora: Date,
  intervaloMs = 60_000,
) {
  if (tentativa >= 5) return null;
  return {
    tentativa: tentativa + 1,
    distribuicaoPendenteEm: new Date(agora.getTime() + intervaloMs),
  };
}
