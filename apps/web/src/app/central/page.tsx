import { ListaConversas } from './lista-conversas';

export default function CentralPage() {
  return (
    <main className="central central-conversas">
      <header className="cabecalho-central">
        <p className="marca">Telos CRM</p>
        <h1>Central de Atendimento</h1>
      </header>
      <ListaConversas />
    </main>
  );
}
