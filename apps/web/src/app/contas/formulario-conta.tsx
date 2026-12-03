'use client';

import { criarAtendenteSchema, type CriarAtendente } from '@telos/contracts';
import { useId, useState, type FormEvent } from 'react';
import { ErroApi } from '@/lib/sessao';

type Props = {
  empresa?: boolean;
  enviar: (entrada: CriarAtendente, nomeEmpresa: string) => Promise<void>;
};

export function FormularioConta({ empresa = false, enviar }: Props) {
  const titulo = useId();
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const papel = empresa ? 'Gestor' : 'Atendente';

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const form = evento.currentTarget;
    const campos = new FormData(form);
    const nomeEmpresa = String(campos.get('empresa') ?? '').trim();
    const nome = String(campos.get('nome') ?? '').trim();
    const email = String(campos.get('email') ?? '').trim().toLowerCase();
    const resultado = criarAtendenteSchema.safeParse({
      nome, email, senhaProvisoria: campos.get('senhaProvisoria'),
    });
    if (!resultado.success || (empresa && !nomeEmpresa)) {
      setErro('Preencha os nomes, o e-mail e uma Senha provisória com pelo menos 8 caracteres.');
      return;
    }
    setErro('');
    setSalvando(true);
    try {
      await enviar(resultado.data, nomeEmpresa);
      form.reset();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : 'Não foi possível salvar. Tente de novo.');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form className="formulario-login bloco-contas" aria-labelledby={titulo} onSubmit={salvar}>
      <h2 id={titulo}>{empresa ? 'Criar Empresa e primeiro Gestor' : 'Criar Atendente'}</h2>
      {empresa && <label>Nome da Empresa <input name="empresa" autoComplete="organization" maxLength={160} required /></label>}
      <label>Nome do {papel} <input name="nome" autoComplete="off" maxLength={160} required /></label>
      <label>E-mail do {papel} <input type="email" name="email" autoComplete="off" maxLength={254} required /></label>
      <label>Senha provisória <input type="password" name="senhaProvisoria" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao" disabled={salvando}>{salvando ? 'Salvando…' : empresa ? 'Criar Empresa e Gestor' : 'Criar Atendente'}</button>
    </form>
  );
}
