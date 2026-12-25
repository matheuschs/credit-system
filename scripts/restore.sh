#!/usr/bin/env bash
# Restaura uma cópia. ATENÇÃO: substitui os dados atuais. Uso: ./scripts/restore.sh backups/arquivo.dump
set -euo pipefail
[ $# -eq 1 ] || { echo "Uso: $0 arquivo.dump"; exit 1; }
cd "$(dirname "$0")/.."
read -r -p "Isto apaga os dados atuais e volta ao backup. Digite SIM para continuar: " answer
[ "$answer" = "SIM" ] || { echo "Cancelado."; exit 1; }
node -e "
require('./backend/node_modules/dotenv').config({ path: 'backend/.env' });
const { execFileSync } = require('child_process');
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL não definida em backend/.env');
execFileSync('pg_restore', ['--clean', '--if-exists', '--no-owner', '--dbname=' + url, process.argv[1]], { stdio: 'inherit' });
" "$1"
echo "Backup restaurado."
