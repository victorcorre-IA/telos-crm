'use client';

import { trocarSenhaProvisoriaSchema } from '@telos/contracts';
import { onIdTokenChanged, signInWithEmailAndPassword, type User } from 'firebase/auth';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { firebaseCliente } from '@/lib/firebase';
import { chamarApi, consultarSessao, destinoSessao, ErroApi, senhaProvisoriaPendente } from '@/lib/sessao';

export function FormularioTroca() {
  const router = useRouter();
  const [usuario, setUsuario] = useState<User | null>(null);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [senhaSalva, setSenhaSalva] = useState(false);

  useEffect(() => {
    let consulta: AbortController | undefined;
    const parar = onIdTokenChanged(firebaseCliente().auth, (atual) => {
      consulta?.abort();
      if (!atual) {
        router.replace('/login');
        return;
      }
      const sinal = new AbortController();
      consulta = sinal;
      void consultarSessao(atual, sinal.signal).then((sessao) => {
        if (!sinal.signal.aborted) router.replace(destinoSessao(sessao));
      }).catch((falha: unknown) => {
        if (sinal.signal.aborted) return;
        if (senhaProvisoriaPendente(falha)) setUsuario(atual);
        else setErro('Não foi possível conferir seu acesso. Entre novamente.');
      });
    });
    return () => { consulta?.abort(); parar(); };
  }, [router]);

  async function trocar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!usuario?.email) return;
    const campos = new FormData(evento.currentTarget);
    const dados = trocarSenhaProvisoriaSchema.safeParse({ senhaAtual: campos.get('senhaAtual'), novaSenha: campos.get('novaSenha') });
    if (!dados.success) {
      setErro('Escolha uma nova senha diferente da atual, com pelo menos 8 caracteres.');
      return;
    }
    if (dados.data.novaSenha !== campos.get('confirmacao')) {
      setErro('A confirmação precisa ser igual à nova senha.');
      return;
    }
    setErro('');
    setSalvando(true);
    try {
      await chamarApi(usuario, '/acesso/trocar-senha', { method: 'POST', body: JSON.stringify(dados.data) });
      setSenhaSalva(true);
      const { user } = await signInWithEmailAndPassword(firebaseCliente().auth, usuario.email, dados.data.novaSenha);
      router.replace(destinoSessao(await consultarSessao(user)));
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : 'Não foi possível concluir a troca. Tente de novo.');
    } finally {
      setSalvando(false);
    }
  }

  if (senhaSalva) return <p role="status">Senha alterada. <Link href="/login">Entre com a nova senha</Link>.</p>;
  if (!usuario) return erro
    ? <p className="erro" role="alert">{erro} <Link href="/login">Voltar ao login</Link></p>
    : <p role="status">Conferindo seu acesso…</p>;

  return (
    <form className="formulario-login" onSubmit={trocar}>
      <label htmlFor="senha-atual">Senha atual</label>
      <input id="senha-atual" name="senhaAtual" type="password" autoComplete="current-password" maxLength={128} required />
      <label htmlFor="nova-senha">Nova senha</label>
      <input id="nova-senha" name="novaSenha" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
      <label htmlFor="confirmacao">Confirmar nova senha</label>
      <input id="confirmacao" name="confirmacao" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar nova senha'}</button>
    </form>
  );
}
