'use client';

import { mensagensPainelSchema, type Conversa, type MensagemPainel, type PapelAtendente } from '@telos/contracts';
import type { User } from 'firebase/auth';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { chamarApi, ErroApi } from '@/lib/sessao';

type Pagina = ReturnType<typeof mensagensPainelSchema.parse>;
type Props = {
  id: string; conversa: Conversa; usuario: User; papel: PapelAtendente;
  aoAssumir: () => void; fechar: () => void;
};

const estados: Record<NonNullable<MensagemPainel['estadoEnvio']>, string> = {
  pendente: 'Na fila de envio', enviando: 'Enviando', enviada: 'Enviada',
  bloqueada: 'Envio bloqueado', incerta: 'Envio sem confirmação', falhou: 'Falha no envio',
};

const estadosIa: Record<NonNullable<Conversa['turnoIa']>['estado'], string> = {
  rajadaAberta: 'Rajada aberta',
  processando: 'Turno da IA em andamento',
  respostaPreparada: 'Resposta preparada pela IA',
  respostaEnfileirada: 'Resposta da IA registrada para envio',
  passagemSinalizada: 'Passagem para humano sinalizada',
  ignorado: 'Turno da IA dispensado',
};

const motivosPassagem: Record<NonNullable<Pagina['briefingDaPassagem']>['motivo'], string> = {
  modelo: 'A IA sinalizou que o Contato precisa de atendimento humano.',
  falhaModelo: 'O modelo ficou indisponível.',
  guardrailsEsgotados: 'As propostas da IA foram vetadas.',
  turnoInterrompido: 'O Turno da IA foi interrompido.',
  semTexto: 'A Rajada chegou sem texto para interpretar.',
  optOutAmbiguo: 'Possível Opt-out. Confira o alcance do pedido com o Contato.',
  optOutInequivoco: 'Opt-out confirmado. Os envios estão bloqueados.',
};

export function PainelConversa({ id, conversa, usuario, papel, aoAssumir, fechar }: Props) {
  const rota = '/conversas/' + encodeURIComponent(id);
  const [pagina, setPagina] = useState<Pagina | null>(null);
  const [antigas, setAntigas] = useState<MensagemPainel[]>([]);
  const [cursorAntigas, setCursorAntigas] = useState<string | null>();
  const [falha, setFalha] = useState('');
  const [optOutDetectado, setOptOutDetectado] = useState(false);
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const fim = useRef<HTMLDivElement>(null);
  const operacao = useRef<{ texto: string; revisao: number; id: string } | null>(null);
  const podeResponder = conversa.donoId === usuario.uid && conversa.estado === 'comAtendente';
  const podeAssumir = conversa.estado !== 'encerrada' && conversa.donoId !== usuario.uid
    && (papel === 'gestor' || (conversa.estado === 'aguardandoHumano' && conversa.donoId === null));
  const optOut = optOutDetectado || pagina?.optOut;
  const turno = papel === 'gestor' ? conversa.turnoIa : null;
  const briefing = pagina?.briefingDaPassagem?.passagemId === conversa.passagemId
    ? pagina?.briefingDaPassagem : null;

  const buscar = useCallback(async (signal?: AbortSignal, cursor?: string) => {
    const query = cursor ? '?antes=' + encodeURIComponent(cursor) : '';
    const resposta = await chamarApi(usuario, rota + '/mensagens' + query, { signal });
    return mensagensPainelSchema.parse(await resposta.json());
  }, [rota, usuario]);

  async function atualizar() {
    setPagina(await buscar());
  }

  useEffect(() => {
    const consulta = new AbortController();
    void buscar(consulta.signal).then((dados) => {
      if (!consulta.signal.aborted) setPagina(dados);
    }).catch(() => {
      if (!consulta.signal.aborted) setFalha('Não foi possível carregar as mensagens.');
    });
    return () => consulta.abort();
  }, [buscar, conversa.ultimaMensagem.mensagemId, conversa.naoLidas, conversa.donoId,
    conversa.passagemId, conversa.passagemPendenteId, conversa.estado]);

  const enviando = pagina?.mensagens.some(({ estadoEnvio }) => estadoEnvio === 'pendente' || estadoEnvio === 'enviando');
  useEffect(() => {
    if (!enviando) return;
    const controle = new AbortController();
    let emAndamento = false;
    const intervalo = window.setInterval(() => {
      if (emAndamento) return;
      emAndamento = true;
      void buscar(controle.signal).then((dados) => {
        if (!controle.signal.aborted) setPagina(dados);
      }).catch(() => {}).finally(() => { emAndamento = false; });
    }, 1_000);
    return () => { controle.abort(); window.clearInterval(intervalo); };
  }, [buscar, enviando]);

  const ultimaId = pagina?.mensagens[0]?.id;
  useEffect(() => {
    fim.current?.scrollIntoView({ block: 'nearest' });
  }, [ultimaId]);

  async function assumir() {
    setOcupado(true);
    setFalha('');
    try {
      await chamarApi(usuario, rota + '/assumir', { method: 'POST', body: JSON.stringify({ donoId: conversa.donoId, revisao: conversa.revisao }) });
      aoAssumir();
    } catch (erro) {
      setFalha(erro instanceof ErroApi ? erro.message : 'Não foi possível assumir a Conversa. Tente novamente.');
    } finally { setOcupado(false); }
  }

  async function responder(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!texto.trim() || !podeResponder || optOut) return;
    const mensagem = texto.trim();
    if (operacao.current?.texto !== mensagem || operacao.current.revisao !== conversa.revisao) {
      operacao.current = { texto: mensagem, revisao: conversa.revisao, id: crypto.randomUUID() };
    }
    setOcupado(true);
    setFalha('');
    try {
      await chamarApi(usuario, rota + '/responder', {
        method: 'POST',
        body: JSON.stringify({ operacaoId: operacao.current.id, revisao: conversa.revisao, texto: mensagem }),
      });
      operacao.current = null;
      setTexto('');
      await atualizar();
    } catch (erro) {
      if (erro instanceof ErroApi && erro.codigo === 'OPT_OUT') setOptOutDetectado(true);
      else setFalha(erro instanceof ErroApi ? erro.message : 'Não foi possível atualizar o envio. Confira o histórico.');
    } finally { setOcupado(false); }
  }

  async function devolverAoBot() {
    setOcupado(true);
    setFalha('');
    try {
      await chamarApi(usuario, rota + '/devolver-ao-bot', {
        method: 'POST', body: JSON.stringify({ donoId: conversa.donoId, revisao: conversa.revisao }),
      });
      if (papel === 'gestor') await atualizar();
    } catch (erro) {
      setFalha(erro instanceof ErroApi ? erro.message : 'Não foi possível devolver ao bot. Tente novamente.');
    } finally { setOcupado(false); }
  }

  const mais = cursorAntigas === undefined ? pagina?.proximo : cursorAntigas;
  const mensagens = Array.from(new Map(
    [...antigas, ...(pagina?.mensagens ?? [])].map((mensagem) => [mensagem.id, mensagem]),
  ).values()).sort((a, b) => a.enviadaEm.localeCompare(b.enviadaEm));

  return (
    <section className="painel-conversas painel-atendimento" aria-label="Conversa aberta">
      <header className="cabecalho-lista cabecalho-atendimento">
        <h2>{conversa.contatoNome ?? 'Contato sem nome'}</h2>
        <div className="acoes-cabecalho">
          {podeAssumir && <button type="button" className="botao" disabled={ocupado} onClick={assumir}>Assumir conversa</button>}
          {pagina?.podeDevolverAoBot && conversa.estado !== 'iaAtendendo' &&
            <button type="button" className="botao-secundario" disabled={ocupado} onClick={devolverAoBot}>Devolver ao bot</button>}
          <button type="button" className="botao-secundario" aria-label="Fechar conversa" onClick={fechar}>Fechar</button>
        </div>
      </header>
      {!briefing && turno && <section className="resumo-turno-ia" aria-label="Pré-atendimento" role="status">
        <strong>{estadosIa[turno.estado]}</strong>
        <span>
          {turno.mensagens} {turno.mensagens === 1 ? 'mensagem na Rajada' : 'mensagens na Rajada'}
          {turno.estado === 'respostaPreparada' && ' · Envio da IA desabilitado'}
        </span>
      </section>}
      {briefing && <section className="briefing-passagem" aria-label="Briefing da passagem">
        <h3>Briefing da passagem</h3>
        <p>{motivosPassagem[briefing.motivo]}</p>
        <dl>
          <div>
            <dt>Fala literal do Contato</dt>
            <dd>{briefing.falaDoContato.length ? briefing.falaDoContato.map(({ mensagemId, texto, recortada }) => (
              <blockquote key={mensagemId}>{texto}{recortada && ' […]'}</blockquote>
            )) : 'Nenhuma fala disponível.'}</dd>
          </div>
          <div>
            <dt>Leitura da IA</dt>
            <dd>{briefing.leituraIa ?? 'Sem leitura da IA.'}</dd>
          </div>
        </dl>
      </section>}
      {falha && <div className="estado-lista" role="alert">
        <p className="erro">{falha}</p>
        <button type="button" className="botao-secundario" onClick={() => {
          setFalha('');
          void atualizar().catch(() => setFalha('Não foi possível carregar as mensagens.'));
        }}>Atualizar conversa</button>
      </div>}
      <div className="historico-conversa">
        {!pagina && !falha && <p role="status">Carregando mensagens…</p>}
        {mais && <button type="button" className="botao-secundario" disabled={carregandoMais} onClick={() => {
          setCarregandoMais(true);
          void buscar(undefined, mais).then((dados) => {
            setAntigas((lista) => [...lista, ...dados.mensagens]);
            setCursorAntigas(dados.proximo);
          }).catch(() => setFalha('Não foi possível carregar mensagens anteriores.'))
            .finally(() => setCarregandoMais(false));
        }}>Carregar mensagens anteriores</button>}
        {mensagens.map((mensagem) => <article key={mensagem.id}
          className={'mensagem-conversa ' + (mensagem.direcao === 'saida' ? 'mensagem-saida' : 'mensagem-entrada')}>
          <p>{mensagem.texto}</p>
          {mensagem.origemAutomatica && <p className="estado-mensagem">
            {mensagem.origemAutomatica === 'ia' ? 'Resposta da IA' : 'Aviso de Passagem para humano'}
          </p>}
          {mensagem.estadoEnvio && <p className="estado-mensagem">{estados[mensagem.estadoEnvio]}</p>}
          {mensagem.motivo && <p className="estado-mensagem">{mensagem.motivo}</p>}
        </article>)}
        <div ref={fim} />
      </div>
      {optOut ? <p role="status" className="opt-out-aviso">Opt-out ativo. O Contato pediu para interromper os envios.</p>
        : podeResponder && pagina && (
          <form className="formulario-resposta" onSubmit={responder}>
            <label htmlFor="resposta">Resposta</label>
            <textarea id="resposta" value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} maxLength={4096} required />
            <button className="botao" disabled={ocupado || !texto.trim()}>Enviar resposta</button>
          </form>
        )}
    </section>
  );
}
