# Sistema de gerenciamento da loja

Vendas, crediário, estoque, compras, caixa, contas a pagar, gastos e painel. Backend Node.js (Express) e frontend React, com PostgreSQL.

## Instalar e rodar (desenvolvimento)

Requisitos: Node.js 20+ e PostgreSQL.

1. Banco (Debian/Ubuntu):
   ```
   sudo -u postgres psql -c "CREATE USER loja PASSWORD 'troque_esta_senha';"
   sudo -u postgres psql -c "CREATE DATABASE loja OWNER loja;"
   ```
2. Backend:
   ```
   cd backend
   npm install
   cp .env.example .env     # preencha DATABASE_URL, JWT_SECRET (openssl rand -hex 48) e ADMIN_*
   npm run migrate
   npm run seed:admin       # depois apague ADMIN_PASSWORD do .env
   npm run dev
   ```
3. Frontend, em outro terminal: `cd frontend && npm install && npm run dev`. Abra http://localhost:5173.

Para atualizar o sistema depois de receber arquivos novos: copie sobre a pasta (mantenha o `.env`), rode `npm run migrate` em `backend/` e reinicie.

## Uso diário na loja (um único endereço)

```
cd frontend && npm install && npm run build
cd ../backend && NODE_ENV=production npm start
```
O backend entrega as telas e a API em `http://localhost:3001`. Outros aparelhos da rede usam `http://IP-DO-COMPUTADOR:3001`.
Se o acesso for por HTTPS (recomendado fora da rede da loja), coloque `COOKIE_SECURE=true` no `.env`. Em HTTP simples, deixe `false`.
Para manter ligado após reiniciar, use um serviço systemd ou o `pm2`.

## Publicar na internet

O passo a passo para a Vercel está em [DEPLOY.md](DEPLOY.md).

## Backup e restauração

```
./scripts/backup.sh                         # cria backups/loja-DATA.dump e apaga os de mais de 30 dias
./scripts/restore.sh backups/ARQUIVO.dump   # substitui os dados atuais
```
Backup diário às 22h (`crontab -e`): `0 22 * * * /caminho/sistema-gerenciamento/scripts/backup.sh`.
Copie a pasta `backups/` para um pen drive ou nuvem: se o computador falhar, a cópia que está nele se perde junto. Teste a restauração de vez em quando.

## Segurança

- Senhas guardadas com bcrypt; sessão de 8 horas em cookie que o JavaScript da página não lê.
- Sair, trocar a senha ou bloquear um usuário encerra as sessões dele na hora.
- Login limitado a 10 tentativas erradas por 15 minutos.
- Valores em dinheiro nunca passam por número decimal do JavaScript; o banco confere cada regra importante.
- Nunca envie o arquivo `.env` ou a pasta `backups/` a ninguém. O `.gitignore` já os exclui.
- Troque a senha do banco e a do administrador antes de usar de verdade.

## Perfis

- **Empresário:** tudo, inclusive caixa, contas, gastos, compras, painel, usuários, descontos e estornos.
- **Funcionário:** vende (sem desconto), recebe crediário na ordem das parcelas, cadastra clientes e consulta produtos e fornecedores, sem ver custo.

## Testes

`cd backend && npm test` (precisa do banco; cada teste financeiro usa um espaço temporário e não mexe nos seus dados).
