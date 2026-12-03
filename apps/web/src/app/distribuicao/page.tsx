import { PainelDistribuicao } from './painel-distribuicao';

export default function DistribuicaoPage() {
  return (
    <main className="central central-contas">
      <header className="cabecalho-central">
        <p className="marca">Telos CRM</p>
        <h1>Distribuição</h1>
      </header>
      <PainelDistribuicao />
    </main>
  );
}
