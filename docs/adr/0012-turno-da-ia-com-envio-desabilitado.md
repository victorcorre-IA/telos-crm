# Rajada e Turno da IA com o envio desabilitado

Nesta fatia, o Turno da IA prepara uma resposta ou sinaliza a Passagem para humano. A Conversa continua disponível para a Distribuição e a Central. O envio da IA fica bloqueado até a validação da Passagem para humano. Uma Passagem decidida pelo modelo, por falha ou por vetos esgotados fica registrada como `handoff.requested`, pronta para a próxima fatia.

A janela da Rajada usa a hora de recebimento no servidor. Mensagens recebidas antes do fechamento estendem a janela em 8 segundos, com teto de 45 segundos a partir da primeira. A gravação da mensagem também grava a Rajada e o prazo no outbox. Tarefas adiantadas leem o novo prazo. O início do Turno fecha a Rajada e cria um registro com ID derivado do pedido, protegendo contra reentrega. A reserva vence em 60 segundos. A recuperação sinaliza Passagem para humano quando o resultado de um Turno interrompido é desconhecido e descarta qualquer resposta atrasada.

Antes de executar e antes de concluir, o Turno confere a Revisão do atendimento, Opt-out, Contato bloqueado e Travas do bot. A proposta usa somente as últimas 30 mensagens da Rajada, com até 1.200 caracteres por mensagem. Ao vetar uma proposta, o guardrail envia o motivo ao modelo. São até três propostas ao todo. Uma falha externa sinaliza Passagem para humano sem repetir a chamada.

O checkpoint em `turnosIa` guarda a entrada, o prompt, a saída, a decisão, o resumo e os tokens disponíveis. A política de TTL é de 30 dias. A Central recebe pelo resumo da Conversa somente o estado e a quantidade de mensagens. O navegador não lê o registro detalhado.

O Turno exige `TELOS_TURNOS_IA=1` na API e `ia.turnosAtivos: true` na Empresa. Em projetos de demonstração, o provedor é local. O adaptador de produção usa Gemini 3.5 Flash-Lite por Genkit com credenciais da conta de serviço. O local padrão do modelo é `global`, configurável em `TELOS_VERTEX_LOCALIZACAO`. A região do Cloud Run permanece a do ADR 0004. [Regiões disponíveis para o Gemini 3.5 Flash-Lite](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-5-flash-lite)

O Cloud Scheduler pode recuperar os eventos pendentes por `POST /interno/ia/recuperar` com o mesmo OIDC das outras filas. O emulador usa a mesma aplicação para consumir eventos vencidos.
