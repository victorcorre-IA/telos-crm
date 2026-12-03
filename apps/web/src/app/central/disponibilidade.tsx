'use client';

import { plantaoSchema } from '@telos/contracts';
import type { User } from 'firebase/auth';
import { onDisconnect, onValue, push, ref, remove, set, type DatabaseReference } from 'firebase/database';
import { useEffect, useState } from 'react';
import { firebaseCliente } from '@/lib/firebase';
import { chamarApi } from '@/lib/sessao';

type Presenca = 'conectando' | 'online' | 'offline';

function presencaDoOperador(empresaId: string, uid: string) {
  return ref(firebaseCliente().database, 'presenca/' + empresaId + '/' + uid);
}

export async function encerrarPresenca(empresaId: string, uid: string) {
  let prazo: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      remove(presencaDoOperador(empresaId, uid)),
      new Promise<void>((resolve) => { prazo = setTimeout(resolve, 1500); }),
    ]);
  } catch {
    // Ainda é possível sair quando a remoção fica a cargo do onDisconnect.
  } finally { clearTimeout(prazo); }
}

export function Disponibilidade({ usuario, empresaId, revisaoAcesso }: { usuario: User; empresaId: string; revisaoAcesso: number }) {
  const [presenca, setPresenca] = useState<Presenca>('conectando');
  const [plantao, setPlantao] = useState<boolean>();
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    void chamarApi(usuario, '/distribuicao/meu-plantao', { signal: controle.signal })
      .then((resposta) => resposta.json())
      .then((dados: unknown) => {
        if (!controle.signal.aborted) setPlantao(plantaoSchema.parse(dados).plantao);
      }).catch(() => {
        if (!controle.signal.aborted) setErro('Não foi possível consultar o Plantão.');
      });
    return () => controle.abort();
  }, [usuario, tentativa]);

  useEffect(() => {
    const { database } = firebaseCliente();
    let ativa = true;
    let conexao: DatabaseReference | undefined;
    const raiz = presencaDoOperador(empresaId, usuario.uid);

    async function limpar(atual: DatabaseReference) {
      // Mantém a remoção no servidor até a remoção explícita ser confirmada.
      await remove(atual);
      await onDisconnect(atual).cancel();
    }

    const parar = onValue(ref(database, '.info/connected'), (snapshot) => {
      if (snapshot.val() !== true) {
        conexao = undefined;
        if (ativa) setPresenca('offline');
        return;
      }

      const atual = push(raiz);
      conexao = atual;
      void (async () => {
        try {
          await onDisconnect(atual).remove();
          if (!ativa || conexao !== atual) return;
          await set(atual, { revisaoAcesso });
          if (!ativa || conexao !== atual) {
            await limpar(atual);
            return;
          }
          setPresenca('online');
        } catch {
          if (ativa && conexao === atual) setPresenca('offline');
        }
      })();
    }, () => { if (ativa) setPresenca('offline'); });

    return () => {
      ativa = false;
      parar();
      if (conexao) void limpar(conexao).catch(() => {});
    };
  }, [empresaId, revisaoAcesso, usuario.uid, tentativa]);

  async function mudarPlantao() {
    if (plantao === undefined || salvando) return;
    setSalvando(true);
    setErro('');
    try {
      await chamarApi(usuario, '/distribuicao/meu-plantao', {
        method: 'PATCH', body: JSON.stringify({ plantao: !plantao }),
      });
      setPlantao(!plantao);
    } catch { setErro('Não foi possível atualizar o Plantão. Tente novamente.'); }
    finally { setSalvando(false); }
  }

  return (
    <div className="disponibilidade">
      <div className="estado-disponibilidade">
        <span role="status">{presenca === 'online' ? 'Online' : presenca === 'offline' ? 'Offline' : 'Conectando…'}</span>
        <button className="botao-secundario" type="button" aria-label="Plantão"
          aria-pressed={plantao ?? false} disabled={plantao === undefined || salvando} onClick={mudarPlantao}>
          {plantao ? 'Em Plantão' : 'Fora de Plantão'}
        </button>
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {(erro || presenca === 'offline') && <button className="botao-secundario" type="button" onClick={() => {
        setErro('');
        setPresenca('conectando');
        setTentativa((valor) => valor + 1);
      }}>Reconectar</button>}
    </div>
  );
}
