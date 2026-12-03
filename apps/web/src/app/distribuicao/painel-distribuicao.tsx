'use client';

import { atendenteDistribuicaoSchema, paginaCarteiraSchema, type ConfigurarAtendente } from '@telos/contracts';
import { onIdTokenChanged, type User } from 'firebase/auth';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { firebaseCliente } from '@/lib/firebase';
import { chamarApi, consultarSessao, ErroApi, senhaProvisoriaPendente } from '@/lib/sessao';
import { ConfiguracaoAtendente } from './configuracao-atendente';

type Atendente = ReturnType<typeof atendenteDistribuicaoSchema.parse>;
type Carteira = ReturnType<typeof paginaCarteiraSchema.parse>;

export function PainelDistribuicao() {
  const router = useRouter();
  const [gestor, setGestor] = useState<User | null>(null);
  const [erroSessao, setErroSessao] = useState(false);

  useEffect(() => {
    let consulta: AbortController | undefined;
    const cancelar = onIdTokenChanged(firebaseCliente().auth, (usuario) => {
      consulta?.abort();
      setGestor(null);
      if (!usuario) {
        router.replace('/login');
        return;
      }
      const controle = new AbortController();
      consulta = controle;
      void consultarSessao(usuario, controle.signal).then((sessao) => {
        if (controle.signal.aborted) return;
        if (sessao.papel === 'gestor') setGestor(usuario);
        else router.replace(sessao.papel === 'equipeTelos' ? '/contas' : '/central');
      }).catch((erro: unknown) => {
        if (controle.signal.aborted) return;
        if (senhaProvisoriaPendente(erro)) router.replace('/trocar-senha');
        else setErroSessao(true);
      });
    }, () => setErroSessao(true));
    return () => { consulta?.abort(); cancelar(); };
  }, [router]);

  if (erroSessao) return <p role="alert">Não foi possível conferir o acesso. <Link href="/login">Voltar ao login</Link></p>;
  if (!gestor) return <p role="status">Carregando Distribuição…</p>;
  return <Configuracoes key={gestor.uid} gestor={gestor} />;
}

function Configuracoes({ gestor }: { gestor: User }) {
  const [equipe, setEquipe] = useState<Atendente[] | null>(null);
  const [carteira, setCarteira] = useState<Carteira | null>(null);
  const [visao, setVisao] = useState('leads');
  const [uid, setUid] = useState('');
  const [tentativa, setTentativa] = useState(0);
  const [pendente, setPendente] = useState<string | null>(null);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');

  const buscarCarteira = useCallback(async (signal?: AbortSignal, cursor?: string) => {
    const query = new URLSearchParams({ visao });
    if (cursor) query.set('antes', cursor);
    const resposta = await chamarApi(gestor, '/distribuicao/carteira?' + query, { signal });
    return paginaCarteiraSchema.parse(await resposta.json());
  }, [gestor, visao]);

  useEffect(() => {
    const controle = new AbortController();
    void Promise.all([
      chamarApi(gestor, '/distribuicao/atendentes', { signal: controle.signal })
        .then((resposta) => resposta.json()).then((dados: unknown) => atendenteDistribuicaoSchema.array().parse(dados)),
      buscarCarteira(controle.signal),
    ]).then(([perfis, contatos]) => {
      if (!controle.signal.aborted) {
        setEquipe(perfis);
        setCarteira(contatos);
      }
    }).catch(() => {
      if (!controle.signal.aborted) setErro('Não foi possível carregar as Carteiras e os Atendentes.');
    });
    return () => controle.abort();
  }, [buscarCarteira, gestor, tentativa]);

  async function transferir(id: string, donoCarteiraId: string | null) {
    setPendente(id);
    setErro('');
    setAviso('');
    try {
      await chamarApi(gestor, '/distribuicao/contatos/' + encodeURIComponent(id) + '/carteira', {
        method: 'PATCH', body: JSON.stringify({ donoCarteiraId }),
      });
      setCarteira((atual) => atual && ({
        ...atual,
        contatos: atual.contatos
          .map((contato) => contato.id === id ? { ...contato, donoCarteiraId } : contato)
          .filter((contato) => visao === 'todos' || contato.donoCarteiraId === null),
      }));
      setAviso('Carteira atualizada.');
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : 'Não foi possível transferir o Contato.');
    } finally { setPendente(null); }
  }

  async function carregarMais(cursor: string) {
    setPendente('paginacao');
    setErro('');
    try {
      const pagina = await buscarCarteira(undefined, cursor);
      setCarteira((atual) => atual && ({
        ...pagina, contatos: [...atual.contatos, ...pagina.contatos],
      }));
    } catch { setErro('Não foi possível carregar mais Contatos.'); }
    finally { setPendente(null); }
  }

  const escolhido = equipe?.find((atendente) => atendente.uid === uid);

  async function salvar(configuracao: ConfigurarAtendente) {
    if (!escolhido) return;
    await chamarApi(gestor, '/distribuicao/atendentes/' + encodeURIComponent(escolhido.uid), {
      method: 'PATCH', body: JSON.stringify(configuracao),
    });
    setEquipe((atual) => atual?.map((item) => item.uid === escolhido.uid ? { ...item, ...configuracao } : item) ?? null);
    setAviso('Jornada e Capacidade salvas.');
  }

  return (
    <>
      <div className="barra-contas">
        <Link className="botao-secundario" href="/central">Voltar à Central</Link>
        <button type="button" className="botao-secundario" onClick={() => { setErro(''); setTentativa((valor) => valor + 1); }}>Atualizar</button>
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {aviso && <p className="aviso-contas" role="status">{aviso}</p>}
      <div className="layout-distribuicao">
        <section className="painel-conversas contas-lista" aria-labelledby="titulo-carteiras">
          <header className="cabecalho-lista">
            <h2 id="titulo-carteiras">Carteiras</h2>
            <label className="rotulo-filtro">Exibir
              <select aria-label="Filtrar Carteiras" value={visao} disabled={pendente !== null} onChange={(e) => {
                setCarteira(null);
                setVisao(e.target.value);
              }}>
                <option value="leads">Carteira de leads</option>
                <option value="todos">Todos os Contatos</option>
              </select>
            </label>
          </header>
          {!carteira && !erro && <p className="estado-lista" role="status">Carregando Contatos…</p>}
          {carteira?.contatos.length === 0 && <p className="estado-lista">Nenhum Contato nesta visão.</p>}
          {carteira && carteira.contatos.length > 0 && (
            <div className="rolagem-contas">
              <table>
                <thead><tr><th>Contato</th><th>Dono da carteira</th></tr></thead>
                <tbody>{carteira.contatos.map((contato) => (
                  <tr key={contato.id}>
                    <td><strong>{contato.nome ?? 'Contato sem nome'}</strong>{contato.telefone && <span className="email-conta">{contato.telefone}</span>}</td>
                    <td><select aria-label={'Carteira de ' + (contato.nome ?? 'Contato sem nome')}
                      value={contato.donoCarteiraId ?? ''} disabled={pendente !== null || !equipe}
                      onChange={(e) => { void transferir(contato.id, e.target.value || null); }}>
                      <option value="">Carteira de leads</option>
                      {equipe?.filter(({ ativo, uid }) => ativo || uid === contato.donoCarteiraId).map((pessoa) => (
                        <option key={pessoa.uid} value={pessoa.uid} disabled={!pessoa.ativo}>{pessoa.nome}</option>
                      ))}
                    </select></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {carteira?.proximo && <div className="estado-lista"><button className="botao-secundario" type="button"
            disabled={pendente !== null} onClick={() => { if (carteira.proximo) void carregarMais(carteira.proximo); }}>Carregar mais Contatos</button></div>}
        </section>
        <section className="painel-conversas bloco-distribuicao" aria-labelledby="titulo-ajustes">
          <h2 id="titulo-ajustes">Atendentes</h2>
          <label className="seletor-empresa">Atendente
            <select value={uid} onChange={(e) => setUid(e.target.value)} disabled={!equipe}>
              <option value="">Selecione um Atendente</option>
              {equipe?.map((pessoa) => <option key={pessoa.uid} value={pessoa.uid}>{pessoa.nome}</option>)}
            </select>
          </label>
          {escolhido && <>
            <p className="texto-auxiliar">
              {escolhido.online ? 'Online' : 'Offline'} · {escolhido.plantao ? 'Em Plantão' : 'Fora de Plantão'} · {escolhido.conversasAbertas} de {escolhido.capacidade} Conversas abertas
            </p>
            <ConfiguracaoAtendente key={escolhido.uid} inicial={escolhido} salvar={salvar} />
          </>}
        </section>
      </div>
    </>
  );
}
