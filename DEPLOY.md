# Publicar: frontend na Vercel + backend e PostgreSQL na Railway

Arquitetura recomendada:

```
Navegador  ──▶  Vercel (frontend estático, HTTPS)
                    │  /api/*  (rewrite transparente)
                    ▼
              Railway (Express, HTTPS)
                    │  DATABASE_URL (rede privada)
                    ▼
              Railway PostgreSQL
```

O navegador fala **somente** com a Vercel. O `vercel.json` redireciona `/api/*` para a Railway. Por isso não há CORS entre domínios diferentes e o cookie de sessão continua sendo "same-site" — não é preciso `SameSite=None`.

## Antes de começar

- Código no GitHub. Confira: `git ls-files | grep "\.env$"` não deve mostrar nada.
- `JWT_SECRET` forte: `openssl rand -hex 48`.
- **Planos:** o Hobby da Vercel é apenas para uso pessoal/não-comercial (os [Termos](https://vercel.com/legal/terms) proíbem uso comercial). Para uma loja de verdade, use Vercel Pro. A Railway tem um plano **Free permanente** com $5 de crédito por mês; os serviços **dormem** após alguns minutos sem tráfego e o banco tem volume de 0,5 GB. Para serviço sempre ligado, backup e HA, use Railway Hobby ($5/mês). Fontes: [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Railway Free](https://docs.railway.com/pricing/free-plan), [Railway Postgres](https://docs.railway.com/databases/postgresql).

---

## 1. Railway: banco de dados

1. Em [railway.com](https://railway.com), crie um projeto (ex.: `sistema-gerenciamento`).
2. **+ New → Database → PostgreSQL**. O serviço vira `Postgres` (se renomear, ajuste a referência no passo 3).
3. Na aba **Variables** do Postgres você verá `DATABASE_URL` (conexão **interna**, usada pelo backend dentro da Railway) e `DATABASE_PUBLIC_URL` (conexão externa).
   - Use `DATABASE_PUBLIC_URL` apenas para psql/DBeaver/pgAdmin na sua máquina. Para habilitá-la: **Settings → Networking → Add Public Access**. Ao conectar de fora, use `sslmode=require`.
   - Nunca coloque a URL do banco no frontend.

## 2. Railway: backend

1. **+ New → GitHub Repo** → selecione o repositório do projeto.
2. No serviço criado: **Settings → Root Directory = `backend`**. A Railway detecta Node pelo `package.json` (`npm install` + `npm start`).
3. **Settings → Networking → Public Networking → Generate Domain**. Anote o domínio, por exemplo `sistema-gerenciamento.up.railway.app`.
4. Na aba **Variables** do serviço backend, adicione:

   | Variável | Valor |
   |---|---|
   | `DATABASE_URL` | `${{ Postgres.DATABASE_URL }}` |
   | `JWT_SECRET` | `openssl rand -hex 48` |
   | `COOKIE_SECURE` | `true` |
   | `CORS_ORIGIN` | `https://SEU-APP.vercel.app` (preencha após o deploy da Vercel) |
   | `NODE_ENV` | `production` |
   | `STORE_TIMEZONE` | `America/Sao_Paulo` |
   | `DB_POOL_MAX` | `5` |

   **Não defina `PORT` manualmente**: a Railway injeta a porta. Se você fixar uma porta diferente do *Target Port*, o resultado é 502.

5. Faça o deploy e teste:

   ```bash
   curl https://SEU-BACKEND.up.railway.app/healthz
   # {"ok":true}
   ```

## 3. Migrations e administrador

Com a [Railway CLI](https://docs.railway.com/guides/cli) instalada:

```bash
railway login
railway link          # escolha o projeto na raiz do repositório
cd backend
railway run --service backend npm run migrate
ADMIN_NAME='Seu Nome' ADMIN_EMAIL='voce@exemplo.com' ADMIN_PASSWORD='uma-senha-forte' \
  railway run --service backend npm run seed:admin
```

O `railway run` injeta as variáveis do serviço, inclusive o `DATABASE_URL` interno — não precisa liberar acesso público ao banco. Depois do seed, remova `ADMIN_PASSWORD` das variáveis.

Se preferir rodar na sua máquina, use `DATABASE_PUBLIC_URL` com `sslmode=require` como `DATABASE_URL` e execute `npm run migrate` / `npm run seed:admin` dentro de `backend/`.

## 4. Vercel: frontend

1. Faça push do código para o GitHub.
2. [vercel.com](https://vercel.com) → **Add New → Project** → importe o repositório.
3. **Root Directory: deixe na raiz** (não use `frontend`). O `vercel.json` da raiz já define:
   - install: `npm ci --prefix frontend`
   - build: `npm run build --prefix frontend`
   - output: `frontend/dist`
   - `/api/*` → `${BACKEND_URL}/api/*`
   - fallback de SPA para `index.html`
4. Em **Settings → Environment Variables** (Production), adicione:

   | Variável | Valor |
   |---|---|
   | `BACKEND_URL` | `https://SEU-BACKEND.up.railway.app` (sem `/` final e sem `/api`) |

   O `BACKEND_URL` é usado no rewrite em tempo de requisição; após alterá-lo, faça um novo deploy.
5. Deploy. Abra `https://SEU-APP.vercel.app/api/healthz` — deve retornar `{"ok":true}` **via Vercel**, provando que o proxy está funcionando.
6. Volte à Railway e atualize `CORS_ORIGIN` com a URL final da Vercel (incluindo preview deploys, se quiser). O proxy já resolve o tema, mas manter o valor correto evita confusão.

## 5. Checklist de comunicação

- [ ] `curl https://BACKEND/healthz` → `{"ok":true}` (Railway ok)
- [ ] `curl https://APP.vercel.app/api/healthz` → `{"ok":true}` (proxy Vercel → Railway ok)
- [ ] Login no site da Vercel funciona e o cookie persiste após recarregar
- [ ] `npm run seed:admin` criou o administrador
- [ ] Nenhum `.env` foi enviado ao GitHub

## Solução de problemas

- **502 na Vercel ou `Application failed to respond`:** quase sempre é Target Port/URL errada. Confira o domínio da Railway, `BACKEND_URL`, e não defina `PORT` na Railway.
- **Login funciona mas desloga ao recarregar:** confirme `COOKIE_SECURE=true` e que você está usando o domínio da Vercel (HTTPS). Se passar a chamar a Railway direto pelo navegador, aí será preciso `SameSite=None; Secure` e CORS explícito — com o proxy isso não é necessário.
- **Erro de CORS:** não deveria acontecer com o proxy. Se aparecer, verifique se a requisição está indo para `/api/...` na Vercel (não direto para a Railway).
- **Banco não conecta:** `DATABASE_URL` interna só funciona entre serviços do mesmo projeto Railway. Ferramentas externas devem usar `DATABASE_PUBLIC_URL` com `sslmode=require`.
- **Primeira requisição lenta:** normal no plano Free da Railway (serviço dorme). Se isso atrapalhar, suba para Railway Hobby.

## Alternativa sem proxy (frontend chama a Railway direto)

Se você não quiser o rewrite, configure no frontend `VITE_API_URL=https://BACKEND/api` (em `frontend/.env.example`) e no backend `CORS_ORIGIN` com a origem exata da Vercel, `COOKIE_SECURE=true` e `COOKIE_SAMESITE=none`. Essa opção exige mais cuidado com CORS e cookies; o proxy descrito acima é a recomendação padrão deste projeto.
