# Modelo de dados: tudo da Empresa embaixo de `empresas/{empresaId}`

Cada **Empresa** é um documento, e tudo que é dela fica em subcoleções dele. O isolamento entre tenants fica no próprio caminho: a regra de segurança compara o `empresaId` do caminho com o do token, e esquecer um filtro numa consulta não vaza dados de outra **Empresa**. Exportar ou apagar uma **Empresa** inteira também vira uma operação só. Na raiz ficam apenas o que precisa ser achado antes de saber a **Empresa** (o token do webhook) e a infraestrutura de eventos.

```
Firebase Auth   usuário (uid, email, senha) + claims { empresaId, papel, trocarSenha }

empresas/{empresaId}                 nome, fuso, status, distribuicao, envio, ia
├── atendentes/{uid}                 id = uid do Auth; nome, email, papel, ativo, fotoPath,
│   │                                plantao, jornada, capacidade, conversasAbertas,
│   │                                ultimaAtribuicaoEm, criadoPor, primeiroAcessoEm
│   └── dispositivos/{id}            token FCM
├── linhas/{linhaId}                 nome, telefone, wahaServidor, wahaSessao, status
├── contatos/{contatoId}             nome, telefone, whatsappIds, donoCarteiraId (null = Carteira de leads),
│                                    origemLinhaId, optOut, forcaHumano
└── conversas/{conversaId}           resumo escutado pela Central: linhaId, contatoId, contatoNome,
    │                                estado, donoId, revisao, atendimentoAtualId, ultimaMensagem,
    │                                naoLidas, aguardandoDesde, silenciadaAte, exclusoesRodizio, devolucoes
    ├── mensagens/{mensagemId}
    ├── atendimentos/{atendimentoId} inclui a Passagem para humano e o Briefing da passagem
    ├── turnosIa/{turnoId}           checkpoint e trace (TTL)
    └── controle/rajada

equipeTelos/{uid}                    perfil da Equipe Telos
webhooksWaha/{hashDoToken}           empresaId, linhaId
outbox/{eventId}                     (TTL)
consumos/{consumidor_eventId}        idempotência dos consumidores (TTL)

Realtime Database   presenca/{empresaId}/{uid}
Cloud Storage       empresas/{empresaId}/conversas/{conversaId}/{mensagemId}.{ext}
                    empresas/{empresaId}/atendentes/{uid}/foto.{ext}
```

## Decisões que o desenho carrega

- **IDs determinísticos**, para `create()` deduplicar reentregas:
  - mensagem recebida = id da mensagem no WAHA;
  - mensagem enviada = id gerado pela API antes do envio;
  - **Contato** = hash de `empresaId` + chatId do WhatsApp. Não usa o telefone, que é dado pessoal e aparece em log quando vira id; o WhatsApp também está migrando para LID, em que o telefone nem sempre vem no evento;
  - **Conversa** = hash de `linhaId` + `contatoId`.
- **Conversa enxuta.** A Central escuta esse documento em tempo real, e cada mudança é cobrada como leitura de cada **Atendente** conectado; o pesado vai para as subcoleções.
- **Distribuição sem varrer Conversas.** `conversasAbertas` e `ultimaAtribuicaoEm` ficam no **Atendente** e mudam na mesma transação que atribui ou encerra; a presença online vem do Realtime Database.
- **O navegador só lê o Firestore.** Toda escrita passa pela API. A única escrita direta do cliente é a presença no Realtime Database.
- **Regras não filtram.** O **Atendente** lê as **Conversas** de que é dono e as da **Fila**; o **Gestor** lê todas. A consulta da Central precisa pedir exatamente isso, senão o Firestore nega a consulta inteira.
- **Mídia no Cloud Storage**, porque um documento do Firestore tem limite de 1 MB.

## Considered Options

- **Coleções na raiz com campo `empresaId`**: descartado; cada consulta e cada regra dependem de lembrar o filtro, e apagar uma **Empresa** exige varrer todas as coleções.

## Consequences

Consultas que cruzam **Empresas** (operação da **Equipe Telos**, reconciliação) usam collection group. Para atender a um pedido de exclusão da LGPD, as **Conversas** de um **Contato** são achadas por `contatoId`, e as mensagens e a mídia delas são apagadas junto.
