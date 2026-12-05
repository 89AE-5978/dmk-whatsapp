#!/usr/bin/env bash
# Instala o serviço MCP opcional. Não publica DNS/nginx nem altera o serviço WhatsApp.
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[[ "$(id -u)" == 0 ]] || { echo 'Execute como root após aprovar a implantação.'; exit 1; }
NODE="$RAIZ/node/bin/node"
NPM="$RAIZ/node/lib/node_modules/npm/bin/npm-cli.js"
[[ -x "$NODE" && -f "$NPM" ]] || { echo 'Instale primeiro o Node próprio do conector WhatsApp.'; exit 1; }
[[ -f /etc/dmk-social-connect/service.env ]] || { echo 'Prepare /etc/dmk-social-connect/service.env usando social-connect/.env.example.'; exit 1; }
export PATH="$RAIZ/node/bin:$PATH"
cd "$RAIZ/social-connect"
"$NODE" "$NPM" ci --include=dev --no-audit --no-fund
"$NODE" "$NPM" run check
"$NODE" "$NPM" test
"$NODE" "$NPM" run build
id dmk-social >/dev/null 2>&1 || useradd --system --home-dir /var/lib/dmk-social-connect --shell /usr/sbin/nologin dmk-social
install -d -m 700 -o dmk-social -g dmk-social /var/lib/dmk-social-connect
chown root:dmk-social /etc/dmk-social-connect/service.env
chmod 640 /etc/dmk-social-connect/service.env
for config in /etc/dmk-social-connect/dmk-connections.json /etc/dmk-social-connect/channels.json; do
  if [[ -f "$config" ]]; then chown root:dmk-social "$config"; chmod 640 "$config"; fi
done
# Caminhos são derivados da pasta real, sem assumir /usr/bin/node na VPS.
sed -e "s|@ROOT@|$RAIZ|g" "$RAIZ/social-connect/dmk-social-connect.service" > /etc/systemd/system/dmk-social-connect.service
systemctl daemon-reload
echo 'Instalado e testado. Serviço ainda não iniciado nem publicado.'
echo 'Após revisar OAuth, credenciais e HTTPS: systemctl enable --now dmk-social-connect'
