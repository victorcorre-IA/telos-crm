'use client';

import { empresaContaSchema, empresaCriadaSchema, type ClaimsFirebase } from '@telos/contracts';
import { onIdTokenChanged, signOut, type User } from 'firebase/auth';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { firebaseCliente } from '@/lib/firebase';
import { chamarApi, consultarSessao, ErroApi, senhaProvisoriaPendente } from '@/lib/sessao';
import { AtendentesEmpresa } from './atendentes-empresa';
import { FormularioConta } from './formulario-conta';

const empresasSchema = empresaContaSchema.array();
type Empresas = ReturnType<typeof empresasSchema.parse>;
type SessaoGestao = Exclude<ClaimsFirebase, { papel: 'atendente' }>;

export function PainelContas() {
  const router = useRouter();
  const [conta, setConta] = useState<{ usuario: User; sessao: SessaoGestao } | null>(null);
  const [empresas, setEmpresas] = useState<Empresas>([]);
  const [empresaId, setEmpresaId] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let consulta: AbortController | undefined;
    const parar = onIdTokenChanged(firebaseCliente().auth, (usuario) => {
      consulta?.abort();
      if (!usuario) {
        router.replace('/login');
        return;
      }
      const atual = new AbortController();
      consulta = atual;
      setConta(null);
      void (async () => {
        try {
          const sessao = await consultarSessao(usuario, atual.signal);
          if (atual.signal.aborted) return;
          if (sessao.papel === 'atendente') {
            router.replace('/central');
            return;
          }
          const resposta = await chamarApi(usuario, '/contas/empresas', { signal: atual.signal });
          const empresas = empresasSchema.parse(await resposta.json());
          if (atual.signal.aborted) return;
          setConta({ usuario, sessao });
          setEmpresas(empresas);
          setEmpresaId(sessao.papel === 'gestor' ? sessao.empresaId : '');
        } catch (falha) {
          if (atual.signal.aborted) return;
          if (senhaProvisoriaPendente(falha)) router.replace('/trocar-senha');
          else setErro(falha instanceof ErroApi ? falha.message : 'Não foi possível carregar as Empresas.');
        }
      })();
    }, () => setErro('Não foi possível consultar seu acesso.'));
    return () => { consulta?.abort(); parar(); };
  }, [router, tentativa]);

  async function sair() {
    try {
      await signOut(firebaseCliente().auth);
      router.replace('/login');
    } catch {
      setErro('Não foi possível sair. Tente de novo.');
    }
  }

  if (!conta) return erro
    ? <div className="estado-lista"><p className="erro" role="alert">{erro}</p><button className="botao-secundario" onClick={() => { setErro(''); setTentativa((valor) => valor + 1); }}>Tentar de novo</button> <Link href="/login">Voltar ao login</Link></div>
    : <p role="status">Carregando Contas…</p>;

  const equipeTelos = conta.sessao.papel === 'equipeTelos';
  return (
    <>
      <div className="barra-contas">
        <p className="texto-auxiliar">{equipeTelos ? 'Equipe Telos' : empresas.find((empresa) => empresa.id === empresaId)?.nome}</p>
        <div className="acoes-cabecalho">
          {!equipeTelos && <Link href="/central" className="botao-secundario">Voltar à Central</Link>}
          <button type="button" className="botao-secundario" onClick={sair}>Sair</button>
        </div>
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {aviso && <p className="aviso-contas" role="status">{aviso}</p>}
      <div className="layout-contas">
        {equipeTelos && (
          <FormularioConta empresa enviar={async (gestor, nome) => {
            const resposta = await chamarApi(conta.usuario, '/contas/empresas', { method: 'POST', body: JSON.stringify({ nome, gestor }) });
            const criada = empresaCriadaSchema.parse(await resposta.json());
            setEmpresas((lista) => lista.some(({ id }) => id === criada.empresaId) ? lista : [...lista, { id: criada.empresaId, nome }]);
            setEmpresaId(criada.empresaId);
            setAviso('Empresa e Gestor criados.');
          }} />
        )}
        <div className="gestao-empresa">
          {equipeTelos && (
            <label className="seletor-empresa">Empresa
              <select value={empresaId} onChange={(evento) => setEmpresaId(evento.target.value)}>
                <option value="">Selecione uma Empresa</option>
                {empresas.map(({ id, nome }) => <option key={id} value={id}>{nome}</option>)}
              </select>
            </label>
          )}
          {empresaId
            ? <AtendentesEmpresa key={empresaId} usuario={conta.usuario} empresaId={empresaId} equipeTelos={equipeTelos} />
            : <p className="estado-lista">Selecione uma Empresa para gerenciar os Atendentes.</p>}
        </div>
      </div>
    </>
  );
}
