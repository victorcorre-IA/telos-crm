# WAHA para conectar as Linhas, com servidor guardado por Linha

As **Linhas** de WhatsApp conectam pelo WAHA (engine NOWEB), que desde a versão 2026.6.1 oferece várias sessões sem licença paga. A Evolution API fica só como alternativa. Cada **Linha** guarda no Firestore em qual servidor WAHA está, e nada no código assume um endereço fixo: assim, quando uma VM encher (~5 **Empresas** com 5 **Linhas** numa e2-medium), dá para aumentar a máquina ou adicionar outra VM e mover **Linhas** só mudando esse campo.

## Consequences

WAHA usa uma API não oficial do WhatsApp; o risco de banimento das **Linhas** é real e precisa de proteção (ritmo de envio, janela de horário, **Opt-out**). A lógica do webhook, anti-ban e status de entrega segue o desenho do DeskcommCRM, que também usa WAHA.
