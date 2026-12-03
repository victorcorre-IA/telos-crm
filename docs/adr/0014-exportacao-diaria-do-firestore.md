# Exportação diária do Firestore para o BigQuery

O Firestore segue como fonte dos dados de Atendimento. Um Cloud Run Job separado da API exporta todas as coleções listadas no ADR 0009 usando a mesma imagem. Na primeira publicação, o Job roda manualmente antes da abertura da operação. Depois roda diariamente às 03h em `America/Sao_Paulo`.

O Job lê todas as páginas e grupos no mesmo `readTime` do Firestore. Cada linha do arquivo NDJSON contém o grupo, o caminho, a Empresa quando identificável e os campos no formato JSON da API do Firestore. Assim a carga aceita dados anteriores e novos campos. A lista de grupos deve acompanhar o modelo de dados conforme novas coleções forem adicionadas. O Firebase Auth, a presença no Realtime Database e os arquivos de mídia ficam nos seus serviços de origem.

O Cloud Storage recebe o arquivo em um bucket privado na mesma região do BigQuery. Uma única carga atômica usa o ID da execução como chave e grava em `documentos_snapshot`. A view `documentos_atual` escolhe a captura mais recente que contém o marcador de conclusão, inclusive se estiver vazia. Uma falha preserva a última captura disponível. Uma execução manual pode refazer uma exportação a partir do estado corrente. O Job tem um limite de 55 minutos, e a execução seguinte pode recuperar uma exportação interrompida.

O bucket expira arquivos após dois dias e a tabela expira partições após sete dias. O dataset fica restrito à operação da Equipe Telos via IAM. O dataset contém dados pessoais e o descarte de uma Empresa ou de um Contato precisa incluir as cópias analíticas e de trânsito que ainda estiverem retidas. O acesso à Central continua pelas regras do Firebase.

## Alternativas consideradas

- Replicar mudanças por coleção com funções. Entregaria menor latência e exigiria gerenciar carregamento inicial, ordem de eventos e recuperação por coleção. A Fase 1 usa relatórios com atualização diária.
- Carregar arquivos nativos de exportação do Firestore. Exigiria uma carga por grupo e tratamento de divergências de esquema ao longo do tempo. O NDJSON permite publicar todos os grupos com uma única carga e evoluir campos sem migração da tabela.
