#!/usr/bin/env bash
# Cópia de segurança do banco. Uso: ./scripts/backup.sh   (guarda em backups/ e apaga as de mais de 30 dias)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
file="backups/loja-$(date +%F-%H%M%S).dump"
node -e "
require('./backend/node_modules/dotenv').config({ path: 'backend/.env' });
const { execFileSync } = require('child_process');
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL não definida em backend/.env');
execFileSync('pg_dump', [url, '--format=custom', '--file=' + process.argv[1]], { stdio: 'inherit' });
" "$file"
find backups -name 'loja-*.dump' -mtime +30 -delete
echo "Backup criado: $file"
