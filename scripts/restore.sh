#!/usr/bin/env bash
# Restaura uma cópia. ATENÇÃO: substitui os dados atuais. Uso: ./scripts/restore.sh backups/arquivo.dump
set -euo pipefail
[ $# -eq 1 ] || { echo "Uso: $0 arquivo.dump"; exit 1; }
cd "$(dirname "$0")/.."
set -a; . backend/.env; set +a
read -r -p "Isto apaga os dados atuais e volta ao backup. Digite SIM para continuar: " answer
[ "$answer" = "SIM" ] || { echo "Cancelado."; exit 1; }
pg_restore --clean --if-exists --no-owner --dbname="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}" "$1"
echo "Backup restaurado."
