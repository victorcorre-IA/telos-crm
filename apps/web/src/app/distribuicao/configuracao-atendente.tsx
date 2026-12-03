'use client';

import { configurarAtendenteSchema, type ConfigurarAtendente } from '@telos/contracts';
import { useState, type FormEvent } from 'react';

const dias = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

export function ConfiguracaoAtendente({
  inicial, salvar,
}: { inicial: ConfigurarAtendente; salvar: (configuracao: ConfigurarAtendente) => Promise<void> }) {
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const campos = new FormData(evento.currentTarget);
    const jornada = dias.flatMap((_, indice) => {
      const dia = indice + 1;
      return campos.get('dia-' + dia)
        ? [{ dia, inicio: campos.get('inicio-' + dia), fim: campos.get('fim-' + dia) }]
        : [];
    });
    const resultado = configurarAtendenteSchema.safeParse({ jornada, capacidade: Number(campos.get('capacidade')) });
    if (!resultado.success) {
      setErro('Informe a Capacidade e horários válidos. O início precisa ser diferente do fim.');
      return;
    }
    setSalvando(true);
    setErro('');
    try {
      await salvar(resultado.data);
    } catch {
      setErro('Não foi possível salvar a Jornada e a Capacidade. Tente novamente.');
    } finally { setSalvando(false); }
  }

  return (
    <form className="formulario-jornada" aria-label="Jornada e Capacidade" onSubmit={enviar}>
      <label className="campo-capacidade">Capacidade
        <input type="number" name="capacidade" min={1} step={1} defaultValue={inicial.capacidade} required />
      </label>
      <fieldset>
        <legend>Jornada no fuso da Empresa</legend>
        {dias.map((nome, indice) => {
          const dia = indice + 1;
          const periodo = inicial.jornada.find((item) => item.dia === dia);
          return <div className="jornada-dia" key={dia}>
            <label><input type="checkbox" name={'dia-' + dia} defaultChecked={Boolean(periodo)} /> {nome}</label>
            <input type="time" name={'inicio-' + dia} aria-label={'Início ' + nome} defaultValue={periodo?.inicio ?? '09:00'} required />
            <input type="time" name={'fim-' + dia} aria-label={'Fim ' + nome} defaultValue={periodo?.fim ?? '18:00'} required />
          </div>;
        })}
      </fieldset>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button className="botao" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar Jornada e Capacidade'}</button>
    </form>
  );
}
