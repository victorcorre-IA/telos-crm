# Contas criadas pelo Telos e pelo Gestor, com senha provisória

Não há cadastro aberto. Na contratação, a **Equipe Telos** cria a **Empresa** e o primeiro **Gestor** (a "conta master"). Os **Atendentes** são criados na interface pelo **Gestor** ou pela **Equipe Telos**. Toda conta nasce com **Senha provisória**, e o primeiro login obriga a trocá-la. Um **Atendente** pertence a uma única **Empresa**, e o login é por email e senha no Firebase Auth.

## Como funciona

- A API cria o usuário no Firebase Auth (Admin SDK), grava `empresas/{empresaId}/atendentes/{uid}` e define as claims `{ empresaId, papel, trocarSenha: true }`.
- Enquanto `trocarSenha` for `true`, o guard da API recusa toda rota exceto a que conclui a troca, e o painel leva direto para a tela de nova senha. A trava fica no token, então nenhuma tela esquecida escapa dela.
- Depois que a pessoa troca a senha no Firebase Auth, a API zera a claim e grava `primeiroAcessoEm`, e o painel renova o token.
- Mudar papel ou desativar alguém: a API altera a claim, revoga os tokens e desativa o usuário no Auth, para que a mudança valha na hora e não só quando o token expirar (até 1 h).
- A **Equipe Telos** tem `papel: "equipeTelos"`, sem `empresaId`, e escolhe a **Empresa** na interface; ela administra contas, mas não lê **Conversas**.

## Considered Options

- **Convite por email com link para definir a senha**: descartado por enquanto; o Telos acompanha a implantação de cada cliente e entrega o acesso pessoalmente.
- **Cadastro aberto**: fora da fase 1; traria cobrança, verificação e abuso para resolver.

## Aplicação da autorização

Para Gestores e Atendentes, a API e as regras de leitura do Firestore comparam o papel e a revisão de acesso do token com o perfil ativo na Empresa. A revisão sobe quando o papel muda ou a conta é desativada. Um token emitido antes da mudança perde acesso mesmo se a pessoa voltar ao papel anterior. A mudança de papel suspende a identidade no Firebase Auth enquanto atualiza as claims e revoga as sessões. A identidade volta a aceitar login com o papel atualizado. A desativação mantém a identidade bloqueada.

O endpoint de troca da Senha provisória confirma a senha atual no Firebase Auth e atualiza a senha antes de gravar o primeiro acesso. A atualização é serializada por perfil. A criação de Empresa e Gestor grava os dois documentos na mesma transação. A identidade começa desativada e é liberada depois de gravar o perfil e as claims. Repetir o cadastro com o mesmo e-mail na mesma Empresa reaproveita a identidade e preserva a senha cadastrada na primeira tentativa.
