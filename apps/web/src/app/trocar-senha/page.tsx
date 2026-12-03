import { FormularioTroca } from './formulario-troca';

export default function TrocarSenhaPage() {
  return (
    <main className="login">
      <section className="painel-login" aria-labelledby="titulo-troca">
        <p className="marca">Telos CRM</p>
        <h1 id="titulo-troca">Trocar Senha provisória</h1>
        <p className="texto-auxiliar">Escolha uma nova senha para liberar seu acesso ao Telos CRM.</p>
        <FormularioTroca />
      </section>
    </main>
  );
}
