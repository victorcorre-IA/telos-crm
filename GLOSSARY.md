# Atendimento

Módulo da fase 1 do Telos CRM: atender, pelo WhatsApp, os contatos das empresas que usam o Telos, com IA no pré-atendimento e atendentes humanos na Central de Atendimento.

## Language

### Quem é quem

**Empresa**:
Quem contrata o Telos; dona das **Linhas**, dos **Atendentes** e dos **Contatos**. É o tenant.
_Avoid_: cliente, conta, organização

**Contato**:
Pessoa que fala com uma **Empresa** pelo WhatsApp.
_Avoid_: cliente, lead (fora de **Carteira de leads**), usuário

**Atendente**:
Pessoa da **Empresa** que responde **Conversas** na Central de Atendimento.
_Avoid_: agente, operador, vendedor

**Gestor**:
**Atendente** com permissão para ver todas as **Conversas** da **Empresa**, **Assumir** qualquer uma, configurar a **Distribuição** e criar ou desativar **Atendentes**. O primeiro **Gestor** de cada **Empresa** (a "conta master") é criado pela **Equipe Telos** na contratação.
_Avoid_: supervisor, admin

**Equipe Telos**:
Pessoas do Telos que criam **Empresas** e o primeiro **Gestor** de cada uma, e podem criar ou desativar **Atendentes** de qualquer **Empresa** pela mesma interface do **Gestor**. Não atendem **Conversas**.
_Avoid_: superadmin, suporte

**Senha provisória**:
Senha definida por quem cria a conta de um **Atendente** ou **Gestor**. Vale só para o primeiro acesso: até trocá-la, a pessoa não usa mais nada no Telos.
_Avoid_: senha temporária, senha inicial

### Canal

**Linha**:
Um número de WhatsApp da **Empresa**, conectado por uma sessão do WAHA. Cada **Linha** sabe em qual servidor WAHA está.
_Avoid_: número, instância, canal

**Opt-out**:
Pedido do **Contato** para não receber mais mensagens. O inequívoco bloqueia envios; o ambíguo vira **Passagem para humano**.
_Avoid_: descadastro, STOP

### Conversa

**Conversa**:
O fio de mensagens entre um **Contato** e uma **Empresa** numa **Linha**. Tem sempre um **Estado da conversa**.
_Avoid_: ticket, chat, protocolo

**Estado da conversa**:
Um destes: IA atendendo, Aguardando humano, Com atendente, Encerrada. Uma mensagem do **Contato** numa **Conversa** Encerrada a reabre como Aguardando humano.
_Avoid_: status

**Atendimento**:
Um ciclo de uma **Conversa**, da abertura ao encerramento. Uma **Conversa** acumula vários **Atendimentos** ao longo do tempo.
_Avoid_: sessão, ticket

**Revisão do atendimento**:
Contador da **Conversa** que sobe a cada vez que ela entra ou sai do estado Encerrada. Trabalho atrasado de uma revisão anterior não envia nada.
_Avoid_: versão, ciclo

**Dono da conversa**:
O **Atendente** responsável pela **Conversa** no momento. Sem dono, ela está na **Fila**.
_Avoid_: responsável, assignee

**Assumir**:
Um **Atendente** ou **Gestor** se tornar **Dono da conversa**. Se dois tentam ao mesmo tempo, só o primeiro consegue.
_Avoid_: pegar, claim

### IA

**Pré-atendimento**:
Fase em que a IA responde o **Contato** antes de qualquer **Atendente**.
_Avoid_: triagem, bot

**Rajada**:
Mensagens seguidas do **Contato** tratadas como uma só entrada: a janela fecha 8 s após a última mensagem, com teto de 45 s desde a primeira.
_Avoid_: lote, burst

**Turno da IA**:
Uma execução da IA respondendo a uma **Rajada**: monta o contexto, chama o modelo, envia pela única ferramenta de envio e fecha com resumo e registro.
_Avoid_: execução, run

**Passagem para humano**:
A IA (ou uma regra antes dela) entrega a **Conversa** para **Distribuição**, avisa o **Contato** e liga as **Travas do bot**.
_Avoid_: handoff, transbordo, escalação

**Briefing da passagem**:
Resumo entregue ao **Atendente** na **Passagem para humano**, separando a fala literal do **Contato** da leitura da IA.
_Avoid_: resumo, contexto

**Travas do bot**:
As três condições que impedem a IA de responder: força humano no **Contato**, **Dono da conversa** humano e silêncio na **Conversa**. Devolver ao bot solta as três juntas.
_Avoid_: pausa, bot desligado

### Distribuição

**Distribuição**:
Escolha do **Dono da conversa** para uma **Conversa** que precisa de humano: primeiro o **Dono da carteira**, se **Elegível**; senão o **Rodízio**.
_Avoid_: roteamento, atribuição automática

**Carteira**:
Conjunto de **Contatos** que pertencem a um **Atendente**.
_Avoid_: portfólio, base

**Carteira de leads**:
**Contatos** da **Empresa** sem **Dono da carteira**. Todo **Contato** novo entra nela quando manda a primeira mensagem para uma **Linha**; é a única porta de entrada de **Contatos** na fase 1. Sai dela quando um **Gestor** o transfere para a **Carteira** de um **Atendente**. Suas **Conversas** vão direto para o **Rodízio**.
_Avoid_: base de leads, contatos sem dono

**Dono da carteira**:
O **Atendente** a quem um **Contato** pertence.
_Avoid_: responsável pelo cliente

**Elegível**:
**Atendente** que está online, de **Plantão**, dentro da **Jornada** e abaixo da **Capacidade**.
_Avoid_: disponível, livre

**Plantão**:
Chave que o **Atendente** liga para aceitar novas **Conversas**.
_Avoid_: status online

**Jornada**:
Horário de trabalho do **Atendente**, no fuso da **Empresa**.
_Avoid_: expediente, turno

**Capacidade**:
Máximo de **Conversas** abertas por **Atendente** (padrão 5).
_Avoid_: limite, carga máxima

**Rodízio**:
Regra que entrega a **Conversa** ao **Atendente Elegível** que recebeu uma há mais tempo.
_Avoid_: round-robin

**Fila**:
**Conversas** que precisam de humano e ainda não têm **Dono da conversa**, ordenadas pela mensagem mais antiga sem resposta.
_Avoid_: espera, backlog

**Devolução ao rodízio**:
Quando o **Dono da conversa** não responde em N minutos, a **Conversa** volta ao **Rodízio** sem ele (por 24 h, no máximo 2 vezes).
_Avoid_: redistribuição, timeout
