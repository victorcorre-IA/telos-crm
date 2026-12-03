import { DateTime } from 'luxon';

const pedidosInequivocos = [
  /^nao (?:quero|desejo) (?:(?:mais )?receber (?:mais )?|mais )mensagens?$/,
  /^nao me (?:mandem|enviem|mande|envie) (?:mais )?mensagens?$/,
  /^(?:pare|parem) de me (?:mandar|enviar) mensagens$/,
  /^(?:remova|retire)m? meu (?:numero|contato) (?:da|de sua) lista$/,
  /^nao (?:me )?contat(?:e|em) mais$/,
];

export function identificarOptOut(texto: string) {
  const pedido = texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[.,!?;:]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^por favor /, '')
    .replace(/ por favor$/, '');
  return pedidosInequivocos.some((regra) => regra.test(pedido));
}

export function proximaJanelaDeEnvio(agora: Date, fuso: string) {
  const local = DateTime.fromJSDate(agora, { zone: fuso });
  if (!local.isValid) throw new Error('Fuso da Empresa inválido.');
  if (local.hour >= 7 && local.hour < 22) return agora;
  return (local.hour < 7 ? local : local.plus({ days: 1 }))
    .startOf('day')
    .set({ hour: 7 })
    .toJSDate();
}
