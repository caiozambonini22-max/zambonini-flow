#!/bin/bash
# Instala/atualiza o Zambonini Flow na VPS (Docker). Uso: curl -fsSL URL | bash
set -e
D=/opt/zambonini-flow
R=https://raw.githubusercontent.com/caiozambonini22-max/zambonini-flow/main
mkdir -p "$D/data"
cd "$D"
for f in index.html engine.js app.js builder.js server.js package.json; do
  curl -fsSL "$R/$f?$(date +%s)" -o "$f"
done
if [ ! -s senha.txt ]; then
  tr -dc 'A-Za-z0-9' </dev/urandom | head -c 12 > senha.txt
fi
docker rm -f zflow >/dev/null 2>&1 || true
NET=""; docker network inspect evolution_default >/dev/null 2>&1 && NET="--network evolution_default"
docker run -d --name zflow --restart unless-stopped $NET -p 127.0.0.1:3000:3000 \
  -v "$D:/app" -w /app -e DATA_FILE=/app/data/data.json -e NO_TUNNEL=1 \
  node:22-alpine node server.js >/dev/null
sleep 3
echo "=============================================="
echo " Zambonini Flow rodando na porta 3000"
echo " Usuario: caio   Senha: $(cat senha.txt)"
echo "=============================================="
docker ps --format '{{.Names}}  {{.Ports}}'
