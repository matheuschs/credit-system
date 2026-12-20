#!/usr/bin/env bash
# Cópia de segurança do banco. Uso: ./scripts/backup.sh   (guarda em backups/ e apaga as de mais de 30 dias)
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . backend/.env; set +a
mkdir -p backups
file="backups/loja-$(date +%F-%H%M%S).dump"
pg_dump "${DATABASE_URL_UNPOOLED:-$DATABASE_URL}" --format=custom --file="$file"
find backups -name 'loja-*.dump' -mtime +30 -delete
echo "Backup criado: $file"
