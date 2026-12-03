# Passagem para humano e ativação explícita do envio da IA

O Opt-out inequívoco continua bloqueando envios. Um pedido ambíguo aciona a Passagem para humano antes do modelo, mesmo em Empresas com Turnos da IA desligados. O aviso ao Contato usa texto fixo e entra na mesma fila por Linha da Central. O consumidor revalida o Opt-out, se o Contato está bloqueado e se a Passagem ainda está vigente antes de avisar.

A Passagem do modelo, por falha ou por vetos esgotados usa o mesmo evento `handoff.requested`. A transação registra o Briefing da passagem no Atendimento, liga força humano no Contato e silêncio na Conversa, preserva o Dono da conversa se houver e solicita Distribuição quando a Conversa ainda precisa dela. O aviso mantém o horário original da Fila. A Central recebe o Briefing pela API com as mesmas permissões do histórico. A fala literal vem das mensagens recebidas e fica separada da leitura opcional da IA.

A ação **Devolver ao bot** é permitida ao Gestor e ao Dono da conversa em Empresas com IA e envio ativos, enquanto o Contato puder receber mensagens. A mesma transação libera a Capacidade, limpa as três Travas, invalida tarefas antigas e faz a próxima mensagem abrir uma Rajada. O Opt-out confirmado segue bloqueado. A revisão do atendimento conserva a semântica do glossário.

A validação da Passagem habilita o caminho de envio da IA quando a API tem `TELOS_TURNOS_IA=1` e a Empresa tem `ia.turnosAtivos: true` e `ia.enviosAtivos: true`. Nessas Empresas, uma Conversa nova pode começar em IA atendendo. O envio revalida a Revisão, o Turno, o Opt-out, a configuração e as Travas do bot na fila existente. Uma Conversa Encerrada reabre em Aguardando humano. Sem ativação do envio, o Turno conserva a preparação de resposta do ADR 0012. Nenhuma Empresa precisa mudar de configuração ao instalar a fatia.

A recuperação existente em `POST /interno/ia/recuperar` agenda também as tarefas de Passagem. Cloud Tasks usa o endpoint `POST /interno/ia/passagens/{eventId}` com OIDC.
