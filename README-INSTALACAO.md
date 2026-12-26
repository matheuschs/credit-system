# Instalação (licença para loja única)

O sistema é entregue para **uma loja por instalação**, hospedada na própria VPS do comprador (Node 22 + PostgreSQL 16 + HTTPS). Não depende de Vercel nem de Railway.

## Requisitos

- VPS Linux com Docker e Docker Compose (ou Node 22 + PostgreSQL 16 instalados diretamente)
- Domínio próprio apontando para a VPS, com portas 80/443 liberadas
- Espaço para o banco e para `backups/`

## 1. Segredos

```bash
cp backend/.env.example backend/.env
chmod 600 backend/.env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"  # JWT_SECRET
```

Preencha no `backend/.env`: `JWT_SECRET`, `CORS_ORIGIN=https://seu-dominio.com`, `STORE_TIMEZONE`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`. Defina também `POSTGRES_PASSWORD` (senha forte e única) no comando de subida ou em `.env` da raiz. **Nunca commite nem envie `backend/.env`.**

## 2. Subir

```bash
POSTGRES_PASSWORD='senha-forte-do-banco' docker compose up -d --build
```

O backend sobe em `127.0.0.1:3001`, servindo a API e o frontend compilado no mesmo domínio (sem CORS entre domínios).

## 3. Migrations e primeiro administrador

```bash
docker compose exec app npm run migrate --prefix backend
docker compose exec app env ADMIN_NAME='Seu Nome' ADMIN_EMAIL='admin@loja.com' \
  ADMIN_PASSWORD='senha-com-16-ou-mais-caracteres' npm run seed:admin --prefix backend
# apague ADMIN_PASSWORD de backend/.env depois do seed
```

A senha do administrador deve ser longa e única. Troque-a em **Minha senha** periodicamente.

## 4. HTTPS obrigatório

Exemplo de `Caddyfile` na VPS (substitua o domínio):

```caddyfile
seu-dominio.com {
    reverse_proxy 127.0.0.1:3001
}
```

Rode `caddy run --config Caddyfile` (ou instale o pacote do Caddy). O Caddy emite e renova o certificado automaticamente. Sem HTTPS o cookie `Secure` não é enviado e o login não funciona.

## 5. Backup e restauração

```bash
./scripts/backup.sh                        # grava backups/loja-DATA.dump (mantém 30 dias)
./scripts/restore.sh backups/loja-XXX.dump # substitui os dados atuais (pede confirmação SIM)
```

Agende no cron (ex.: todo dia às 22h): `0 22 * * * /caminho/scripts/backup.sh >> /caminho/backups/backup.log 2>&1`. Copie os `.dump` para outro disco/servidor e **teste a restauração** periodicamente em ambiente de cópia.

## 6. Atualização

```bash
git pull
POSTGRES_PASSWORD='...' docker compose up -d --build
docker compose exec app npm run migrate --prefix backend
```

Rode as migrations **antes** de liberar o código novo, quando houver arquivos `.sql` novos.

## Importação de ficha por foto (OCR)

Na aba **Crediário**, administradores podem clicar em **Importar foto da ficha** para abrir a câmera (ou escolher da galeria), tirar a foto e conferir os dados extraídos antes de salvar.

- O reconhecimento é feito **localmente com Tesseract.js (`por+eng`)** no backend, após pré-processamento da imagem com `sharp` (recorte do fundo, ampliação, contraste, nitidez e múltiplas passadas): nenhuma foto é enviada a API externa nem armazenada.
- Na primeira execução, os modelos de idioma são baixados e guardados em `data/ocr` (volume `ocrdata` no Docker); nas próximas vezes funciona offline.
- Se a ficha ocupar pouco da foto, arraste sobre o cartão na tela para **recortar e ampliar** antes de analisar. Letra manuscrita pode gerar incerteza: revise e corrija os campos (ou use **Preencher manualmente**) antes de confirmar. A câmera exige **HTTPS** (já obrigatório para o login).
- Configurações opcionais: `OCR_LANG=por`, `OCR_CONF_MIN=75` em `backend/.env`.

## Segurança operacional

- Mantenha o sistema operacional, Docker e PostgreSQL atualizados.
- Não exponha a porta 3001 publicamente; só o proxy HTTPS (80/443).
- Use firewall (UFW) liberando apenas SSH, 80 e 443.
- Revise periodicamente os usuários (`ADMIN`/`OPERATOR`) e desative contas que não são mais usadas.
- Este sistema trata CPF e dados financeiros: conforme a LGPD, informe a política de privacidade aos clientes e limite o acesso físico à VPS e aos backups.
