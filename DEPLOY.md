# Publicar na Vercel

O sistema roda em um único projeto da Vercel: as telas (frontend) ficam na rede de distribuição da Vercel e a API (backend) roda como função em `/api`. O banco de dados PostgreSQL fica fora da Vercel, em um serviço próprio.

## Antes de começar

- **Plano:** a Vercel restringe o plano gratuito (Hobby) a uso pessoal e não comercial. Um sistema usado por uma loja precisa do plano **Pro**.
- **Banco:** use o Neon pela loja de integrações da Vercel (Storage → Neon). Escolha a região de São Paulo, se estiver disponível, para ficar perto da função e dos usuários.
- **Código no GitHub:** o `.gitignore` já exclui `.env` e `node_modules`. Confira com `git ls-files | grep "\.env$"` que nada com senha foi enviado.

## Passo a passo

1. **Crie o banco.** No painel da Vercel, abra o projeto (ou crie um), vá em *Storage*, adicione o Neon e conecte ao projeto. A integração cria duas variáveis: `DATABASE_URL`, com pooler, usada pelo sistema, e `DATABASE_URL_UNPOOLED`, direta, usada nas migrations e nos backups.

2. **Crie as tabelas e o administrador**, no seu computador, usando as duas conexões do banco novo (copie os valores em *Storage* ou com `vercel env pull`):
   ```bash
   cd backend
   export DATABASE_URL='...'            # com pooler
   export DATABASE_URL_UNPOOLED='...'   # direta
   export JWT_SECRET='qualquer-texto-com-32-ou-mais-caracteres'   # só para este comando
   npm run migrate
   ADMIN_NAME='Seu Nome' ADMIN_EMAIL='voce@exemplo.com' ADMIN_PASSWORD='uma-senha-forte' npm run seed:admin
   ```

3. **Suba o projeto para o GitHub.**

4. **Importe na Vercel:** *Add New → Project*, escolha o repositório e deixe o **Root Directory na raiz** (não use `backend` nem `frontend`). O `vercel.json` já traz os comandos de instalação, de build e a pasta de saída.

5. **Variáveis de ambiente** (*Settings → Environment Variables*, ambiente Production):

   | Variável | Valor |
   |---|---|
   | `DATABASE_URL` | já vem da integração (com pooler) |
   | `JWT_SECRET` | um texto aleatório: `openssl rand -hex 48` |
   | `COOKIE_SECURE` | `true` |
   | `STORE_TIMEZONE` | `America/Sao_Paulo` |

6. **Faça o deploy** e abra o endereço do projeto. Entre com o administrador criado no passo 2 e confira Painel, Gastos e Contas.

## Atualizações

- `git push` publica uma versão nova automaticamente.
- **Migrations em primeiro lugar:** quando uma versão trouxer arquivos novos em `backend/src/database/migrations`, rode `npm run migrate` (como no passo 2) **antes** de publicar o código que depende delas. O banco antigo continua funcionando com o código antigo enquanto isso.

## Backup

- O Neon guarda o histórico do banco e permite voltar a um ponto anterior. Veja o prazo disponível no seu plano.
- Para ter uma cópia sua, use `./scripts/backup.sh` no computador, com `DATABASE_URL_UNPOOLED` definida. Guarde o arquivo fora do computador.

## Limitações de rodar sem servidor fixo

- **Limite de tentativas de login:** ele é contado na memória de cada instância da função, então vale menos que no servidor próprio. Use senhas fortes e, se o seu plano tiver, uma regra de limite de requisições no firewall da Vercel para `/api/auth/login`.
- **Primeiro acesso depois de um tempo parado** pode demorar um pouco mais, porque a função precisa iniciar.
- **O tema e as demais configurações** ficam no navegador de cada pessoa.
