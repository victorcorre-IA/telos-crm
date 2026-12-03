'use client';

import { signInWithEmailAndPassword } from 'firebase/auth';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { firebaseCliente } from '@/lib/firebase';
import { consultarSessao, destinoSessao, senhaProvisoriaPendente } from '@/lib/sessao';

export function FormularioLogin() {
  const router = useRouter();
  const [erro, setErro] = useState(false);
  const [entrando, setEntrando] = useState(false);

  async function entrar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const dados = new FormData(event.currentTarget);
    setErro(false);
    setEntrando(true);
    try {
      const { user } = await signInWithEmailAndPassword(
        firebaseCliente().auth, String(dados.get('email')).trim(), String(dados.get('senha')),
      );
      router.replace(destinoSessao(await consultarSessao(user)));
    } catch (erro) {
      if (senhaProvisoriaPendente(erro)) {
        router.replace('/trocar-senha');
        return;
      }
      setErro(true);
      setEntrando(false);
    }
  }

  return (
    <form className="formulario-login" onSubmit={entrar}>
      <label htmlFor="email">E-mail</label>
      <input id="email" name="email" type="email" autoComplete="username" required />
      <label htmlFor="senha">Senha</label>
      <input id="senha" name="senha" type="password" autoComplete="current-password" required />
      {erro && <p className="erro" role="alert">Não foi possível entrar. Confira os dados e tente de novo.</p>}
      <button className="botao" type="submit" disabled={entrando}>
        {entrando ? 'Entrando…' : 'Entrar'}
      </button>
    </form>
  );
}
