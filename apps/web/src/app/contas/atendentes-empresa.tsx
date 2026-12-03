'use client';

import { atendenteContaSchema, type AtendenteConta, type PapelAtendente } from '@telos/contracts';
import type { User } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { chamarApi, ErroApi } from '@/lib/sessao';
import { FormularioConta } from './formulario-conta';

const atendentesSchema = atendenteContaSchema.array();
const papeis = { gestor: 'Gestor', atendente: 'Atendente' };

export function AtendentesEmpresa({ usuario, empresaId, equipeTelos }: { usuario: User; empresaId: string; equipeTelos: boolean }) {
  const caminho = '/contas/empresas/' + encodeURIComponent(empresaId) + '/atendentes';
  const [atendentes, setAtendentes] = useState<AtendenteConta[] | null>(null);
  const [erro, setErro] = useState('');
  const [tentativa, setTentativa] = useState(0);
  const [pendente, setPendente] = useState<string | null>(null);

  useEffect(() => {
    const consulta = new AbortController();
    void chamarApi(usuario, caminho, { signal: consulta.signal })
      .then(async (resposta) => {
        const lista = atendentesSchema.parse(await resposta.json());
        if (!consulta.signal.aborted) setAtendentes(lista);
      })
      .catch(() => {
        if (!consulta.signal.aborted) setErro('Não foi possível carregar os Atendentes.');
      });
    return () => consulta.abort();
  }, [caminho, tentativa, usuario]);

  async function atualizar(uid: string, papel?: PapelAtendente) {
    setPendente(uid);
    setErro('');
    try {
      const alvo = caminho + '/' + encodeURIComponent(uid);
      if (papel) await chamarApi(usuario, alvo + '/papel', { method: 'PATCH', body: JSON.stringify({ papel }) });
      else await chamarApi(usuario, alvo + '/desativar', { method: 'POST' });
      setAtendentes((lista) => lista?.map((conta) => conta.uid === uid
        ? (papel ? { ...conta, papel } : { ...conta, ativo: false })
        : conta) ?? null);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : 'Não foi possível atualizar a conta.');
    } finally {
      setPendente(null);
    }
  }

  return (
    <>
      <section className="painel-conversas contas-lista" aria-label="Atendentes da Empresa">
        <header className="cabecalho-lista"><h2>Atendentes</h2></header>
        {erro && <div className="estado-lista"><p className="erro" role="alert">{erro}</p><button type="button" className="botao-secundario" onClick={() => { setErro(''); setTentativa((atual) => atual + 1); }}>Atualizar lista</button></div>}
        {!erro && !atendentes && <p className="estado-lista" role="status">Carregando Atendentes…</p>}
        {atendentes?.length === 0 && <p className="estado-lista">Nenhum Atendente cadastrado.</p>}
        {!!atendentes?.length && (
          <div className="rolagem-contas">
            <table>
              <thead><tr><th>Nome e e-mail</th><th>Papel</th><th>Acesso</th><th>Ações</th></tr></thead>
              <tbody>
                {atendentes.map((conta) => (
                  <tr key={conta.uid}>
                    <td><strong>{conta.nome}</strong><span className="texto-auxiliar email-conta">{conta.email}</span></td>
                    <td>{equipeTelos && conta.ativo
                      ? <select value={conta.papel} aria-label={'Papel de ' + conta.nome} disabled={pendente !== null} onChange={(evento) => {
                          void atualizar(conta.uid, evento.target.value === 'gestor' ? 'gestor' : 'atendente');
                        }}><option value="gestor">Gestor</option><option value="atendente">Atendente</option></select>
                      : papeis[conta.papel]}</td>
                    <td>{conta.ativo ? conta.trocarSenha ? 'Senha provisória' : 'Ativo' : 'Desativado'}</td>
                    <td>{conta.ativo && (equipeTelos || conta.papel === 'atendente') && <button type="button" className="botao-secundario" disabled={pendente !== null} onClick={() => { void atualizar(conta.uid); }}>Desativar</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <FormularioConta enviar={async (entrada) => {
        const resposta = await chamarApi(usuario, caminho, { method: 'POST', body: JSON.stringify(entrada) });
        const novo = atendenteContaSchema.parse(await resposta.json());
        setAtendentes((lista) => [...(lista ?? []).filter(({ uid }) => uid !== novo.uid), novo]);
      }} />
    </>
  );
}
