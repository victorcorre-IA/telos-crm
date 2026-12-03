'use client';

import { conversaSchema, type Conversa } from '@telos/contracts';
import { onIdTokenChanged, signOut } from 'firebase/auth';
import { collection, limit, onSnapshot, orderBy, query, type Unsubscribe } from 'firebase/firestore';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { firebaseCliente } from '@/lib/firebase';
import { consultarSessao, senhaProvisoriaPendente } from '@/lib/sessao';

type Item = { id: string; conversa: Conversa };
type Lista = { tipo: 'carregando' | 'erro' | 'atendente' } | { tipo: 'pronta'; itens: Item[] };

const estados: Record<Conversa['estado'], string> = {
  aguardandoHumano: 'Aguardando humano',
  iaAtendendo: 'IA atendendo',
  comAtendente: 'Com atendente',
  encerrada: 'Encerrada',
};

export function ListaConversas() {
  const router = useRouter();
  const [lista, setLista] = useState<Lista>({ tipo: 'carregando' });
  const [tentativa, setTentativa] = useState(0);
  const [quantidade, setQuantidade] = useState(100);
  const [erroAoSair, setErroAoSair] = useState(false);

  useEffect(() => {
    let cancelarSessao: AbortController | undefined;
    let pararConversas: Unsubscribe | undefined;
    let pararAuth: Unsubscribe | undefined;
    let ativo = true;
    const falhar = () => {
      if (ativo) setLista({ tipo: 'erro' });
    };

    try {
      const { auth, firestore } = firebaseCliente();
      pararAuth = onIdTokenChanged(auth, (usuario) => {
        cancelarSessao?.abort();
        pararConversas?.();
        setLista({ tipo: 'carregando' });
        if (!usuario) {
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
          if (sessao.papel === 'atendente') {
            setLista({ tipo: 'atendente' });
            return;
          }

          const conversas = collection(firestore, 'empresas', sessao.empresaId, 'conversas');
          pararConversas = onSnapshot(
            query(conversas, orderBy('ultimaMensagem.enviadaEm', 'desc'), limit(quantidade)),
            { includeMetadataChanges: true },
            (snapshot) => {
              if (consulta.signal.aborted || snapshot.metadata.fromCache) return;
              try {
                setLista({
                  tipo: 'pronta',
                  itens: snapshot.docs.map((doc) => ({ id: doc.id, conversa: conversaSchema.parse(doc.data()) })),
                });
              } catch {
                falhar();
              }
            },
            falhar,
          );
        }).catch((erro: unknown) => {
          if (consulta.signal.aborted) return;
          if (senhaProvisoriaPendente(erro)) router.replace('/trocar-senha');
          else falhar();
        });
      }, falhar);
    } catch {
      queueMicrotask(falhar);
    }
    return () => {
      ativo = false;
      cancelarSessao?.abort();
      pararConversas?.();
      pararAuth?.();
    };
  }, [quantidade, router, tentativa]);

  async function sair() {
    setErroAoSair(false);
    try {
      await signOut(firebaseCliente().auth);
      router.replace('/login');
    } catch {
      setErroAoSair(true);
    }
  }

  return (
    <section aria-label="Conversas" className="painel-conversas">
      <header className="cabecalho-lista">
        <h2>Conversas</h2>
        <div className="acoes-cabecalho">
          {lista.tipo === 'pronta' && <Link className="botao-secundario" href="/contas">Gerenciar Contas</Link>}
          <button className="botao-secundario" onClick={sair} type="button">Sair</button>
        </div>
      </header>
      {erroAoSair && <p className="erro" role="alert">Não foi possível sair. Tente de novo.</p>}
      {lista.tipo === 'carregando' && <p className="estado-lista" role="status">Carregando Conversas…</p>}
      {lista.tipo === 'atendente' && <p className="estado-lista" role="status">Seu acesso como Atendente está pronto.</p>}
      {lista.tipo === 'erro' && (
        <div className="estado-lista">
          <p className="erro" role="alert">Não foi possível carregar as Conversas.</p>
          <button className="botao-secundario" type="button" onClick={() => {
            setLista({ tipo: 'carregando' });
            setTentativa((valor) => valor + 1);
          }}>Tentar de novo</button>
        </div>
      )}
      {lista.tipo === 'pronta' && lista.itens.length === 0 && (
        <p className="estado-lista" role="status">Nenhuma Conversa recebida.</p>
      )}
      {lista.tipo === 'pronta' && lista.itens.length > 0 && (
        <ul className="lista-conversas">
          {lista.itens.map(({ id, conversa }) => (
            <li className="conversa" key={id}>
              <div className="resumo-conversa">
                <p className="contato">{conversa.contatoNome ?? 'Contato sem nome'}</p>
                <p className="mensagem">{conversa.ultimaMensagem.texto}</p>
              </div>
              <div className="detalhes-conversa">
                <p className="estado-conversa">{estados[conversa.estado]}</p>
                {conversa.naoLidas > 0 && <p>{conversa.naoLidas} {conversa.naoLidas === 1 ? 'não lida' : 'não lidas'}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {lista.tipo === 'pronta' && lista.itens.length === quantidade && (
        <div className="estado-lista">
          <button className="botao-secundario" type="button" onClick={() => setQuantidade((valor) => valor + 100)}>
            Mostrar mais Conversas
          </button>
        </div>
      )}
    </section>
  );
}
