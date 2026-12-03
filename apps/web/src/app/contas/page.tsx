import { PainelContas } from './painel-contas';

export default function ContasPage() {
  return (
    <main className="central central-contas">
      <header className="cabecalho-central">
        <p className="marca">Telos CRM</p>
        <h1>Contas</h1>
      </header>
      <PainelContas />
    </main>
  );
}
