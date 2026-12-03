'use client';

import { conversaSchema, type Conversa, type PapelAtendente } from '@telos/contracts';
import { onIdTokenChanged, signOut, type User } from 'firebase/auth';
import { collection, limit, onSnapshot, orderBy, query, where, type Unsubscribe } from 'firebase/firestore';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { firebaseCliente } from '@/lib/firebase';
import { consultarSessao, senhaProvisoriaPendente } from '@/lib/sessao';
import { Disponibilidade, encerrarPresenca } from './disponibilidade';
import { PainelConversa } from './painel-conversa';

type Item = { id: string; conversa: Conversa };
type Lista = { tipo: 'carregando' | 'erro' } | { tipo: 'pronta'; itens: Item[] };

const estados: Record<Conversa['estado'], string> = {
  aguardandoHumano: 'Aguardando humano', iaAtendendo: 'IA atendendo',
  comAtendente: 'Com atendente', encerrada: 'Encerrada',
};

export function ListaConversas() {
  const router = useRouter();
  const [lista, setLista] = useState<Lista>({ tipo: 'carregando' });
  const [identidade, setIdentidade] = useState<{ usuario: User; papel: PapelAtendente; empresaId: string; revisaoAcesso: number } | null>(null);
  const [aba, setAba] = useState<'fila' | 'minhas'>('fila');
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [quantidade, setQuantidade] = useState(100);
  const [erroAoSair, setErroAoSair] = useState(false);

  useEffect(() => {
    let cancelarSessao: AbortController | undefined;
    let pararConversas: Unsubscribe | undefined;
    let pararAuth: Unsubscribe | undefined;
    let ativo = true;
    const falhar = () => { if (ativo) setLista({ tipo: 'erro' }); };

    try {
      const { auth, firestore } = firebaseCliente();
      pararAuth = onIdTokenChanged(auth, (usuario) => {
        cancelarSessao?.abort();
        pararConversas?.();
        setLista({ tipo: 'carregando' });
        if (!usuario) {
          setIdentidade(null);
          router.replace('/login');
          return;
        }
        const consulta = new AbortController();
        cancelarSessao = consulta;
        void consultarSessao(usuario, consulta.signal).then((sessao) => {
          if (consulta.signal.aborted) return;
          if (sessao.papel === 'equipeTelos') {
            router.replace('/contas');
            return;
          }
          setIdentidade({
            usuario, papel: sessao.papel, empresaId: sessao.empresaId,
            revisaoAcesso: sessao.revisaoAcesso ?? 0,
          });
          const conversas = collection(firestore, 'empresas', sessao.empresaId, 'conversas');
          const escopo = sessao.papel === 'gestor'
            ? query(conversas, orderBy('ultimaMensagem.enviadaEm', 'desc'), limit(quantidade))
            : aba === 'fila'
              ? query(conversas, where('donoId', '==', null), where('estado', '==', 'aguardandoHumano'), orderBy('aguardandoDesde'), limit(quantidade))
              : query(conversas, where('donoId', '==', usuario.uid), orderBy('ultimaMensagem.enviadaEm', 'desc'), limit(quantidade));
          pararConversas = onSnapshot(escopo, { includeMetadataChanges: true }, (snapshot) => {
            if (consulta.signal.aborted || snapshot.metadata.fromCache) return;
            try {
              setLista({ tipo: 'pronta', itens: snapshot.docs.map((doc) => ({ id: doc.id, conversa: conversaSchema.parse(doc.data()) })) });
            } catch { falhar(); }
          }, falhar);
        }).catch((erro: unknown) => {
          if (consulta.signal.aborted) return;
          if (senhaProvisoriaPendente(erro)) router.replace('/trocar-senha');
          else falhar();
        });
      }, falhar);
    } catch { queueMicrotask(falhar); }
    return () => {
      ativo = false;
      cancelarSessao?.abort();
      pararConversas?.();
      pararAuth?.();
    };
  }, [aba, quantidade, router, tentativa]);

  async function sair() {
    setErroAoSair(false);
    try {
      if (identidade) await encerrarPresenca(identidade.empresaId, identidade.usuario.uid);
      await signOut(firebaseCliente().auth);
      router.replace('/login');
    } catch { setErroAoSair(true); }
  }

  const conversaAberta = lista.tipo === 'pronta' ? lista.itens.find(({ id }) => id === selecionada) : undefined;

  return (
    <div className="central-atendimento">
      <section aria-label="Conversas" className="painel-conversas">
        <header className="cabecalho-lista">
          <h2>Conversas</h2>
          <div className="acoes-cabecalho">
            {identidade?.papel === 'gestor' && <Link className="botao-secundario" href="/distribuicao">Distribuição</Link>}
            {identidade?.papel === 'gestor' && <Link className="botao-secundario" href="/contas">Gerenciar Contas</Link>}
            <button className="botao-secundario" onClick={sair} type="button">Sair</button>
          </div>
        </header>
        {identidade && <Disponibilidade usuario={identidade.usuario} empresaId={identidade.empresaId} revisaoAcesso={identidade.revisaoAcesso} />}
        {identidade?.papel === 'atendente' && (
          <div className="abas-conversas" aria-label="Visões de Conversas">
            <button type="button" aria-pressed={aba === 'fila'} onClick={() => { setSelecionada(null); setAba('fila'); }}>Fila</button>
            <button type="button" aria-pressed={aba === 'minhas'} onClick={() => { setSelecionada(null); setAba('minhas'); }}>Minhas Conversas</button>
          </div>
        )}
        {erroAoSair && <p className="erro" role="alert">Não foi possível sair. Tente de novo.</p>}
        {lista.tipo === 'carregando' && <p className="estado-lista" role="status">Carregando Conversas…</p>}
        {lista.tipo === 'erro' && (
          <div className="estado-lista">
            <p className="erro" role="alert">Não foi possível carregar as Conversas.</p>
            <button className="botao-secundario" type="button" onClick={() => {
              setLista({ tipo: 'carregando' });
              setTentativa((valor) => valor + 1);
            }}>Tentar de novo</button>
          </div>
        )}
        {lista.tipo === 'pronta' && lista.itens.length === 0 && <p className="estado-lista" role="status">Nenhuma Conversa recebida.</p>}
        {lista.tipo === 'pronta' && lista.itens.length > 0 && (
          <ul className="lista-conversas">
            {lista.itens.map(({ id, conversa }) => (
              <li key={id}>
                <button type="button" className="conversa abrir-conversa" aria-pressed={id === selecionada} onClick={() => setSelecionada(id)}>
                  <span className="resumo-conversa">
                    <span className="contato">{conversa.contatoNome ?? 'Contato sem nome'}</span>
                    <span className="mensagem">{conversa.ultimaMensagem.texto}</span>
                  </span>
                  <span className="detalhes-conversa">
                    <span className="estado-conversa">{estados[conversa.estado]}</span>
                    {conversa.donoNome && <span>{conversa.donoNome}</span>}
                    {conversa.criterioDistribuicao && <span>{conversa.criterioDistribuicao === 'carteira' ? 'Carteira' : 'Rodízio'}</span>}
                    {conversa.naoLidas > 0 && <span>{conversa.naoLidas} {conversa.naoLidas === 1 ? 'não lida' : 'não lidas'}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {lista.tipo === 'pronta' && lista.itens.length === quantidade && (
          <div className="estado-lista">
            <button className="botao-secundario" type="button" onClick={() => setQuantidade((valor) => valor + 100)}>Mostrar mais Conversas</button>
          </div>
        )}
      </section>
      {conversaAberta && identidade ? (
        <PainelConversa key={conversaAberta.id} {...conversaAberta} {...identidade}
          aoAssumir={() => { if (identidade.papel === 'atendente') setAba('minhas'); }}
          fechar={() => setSelecionada(null)} />
      ) : <p className="instrucoes-conversa">Selecione uma Conversa para ver as mensagens.</p>}
    </div>
  );
}
