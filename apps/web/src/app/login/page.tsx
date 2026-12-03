import { FormularioLogin } from './formulario-login';

export default function LoginPage() {
  return (
    <main className="login">
      <section className="painel-login" aria-labelledby="titulo-login">
        <p className="marca">Telos CRM</p>
        <h1 id="titulo-login">Entrar na Central</h1>
        <FormularioLogin />
      </section>
    </main>
  );
}
