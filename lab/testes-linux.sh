#!/usr/bin/env bash
# DMK WhatsApp - laboratório: roda a suíte completa num Linux, como root, igual ao CI (.github/workflows/testes.yml).
# No Windows, 12 testes não se aplicam (permissões POSIX, scripts bash que exigem root, atualizador com git/tar).
#
#   Do Windows:  wsl -d Ubuntu-24.04 -u root -- bash lab/testes-linux.sh
#   (rode a partir da pasta do projeto; o WSL entra nela sozinho, em /mnt/d/...)
#
# Usa um Node próprio (versão de NODE_VERSION, baixado de nodejs.org com conferência SHA-256) em ~/.dmk-lab/node
# e uma cópia do código em ~/.dmk-lab/repo (no disco do Linux, onde chmod funciona). Nada é instalado no sistema.
# node_modules não vem do Windows (cópia pesada pelo /mnt): as dependências são instaladas na cópia do Linux.
set -euo pipefail
ORIGEM="$(cd "$(dirname "$0")/.." && pwd)"
LAB="$HOME/.dmk-lab"; V="$(tr -d '[:space:]' < "$ORIGEM/NODE_VERSION")"
ARQ="node-v$V-linux-x64"; NODE="$LAB/node/$ARQ/bin"
[ "$(id -u)" = 0 ] || { echo "Rode como root (wsl ... -u root), igual ao CI."; exit 1; }
mkdir -p "$LAB/node"
if [ ! -x "$NODE/node" ]; then
  echo "Baixando Node $V (nodejs.org)..."
  cd "$LAB/node"
  curl -fsSLO "https://nodejs.org/dist/v$V/$ARQ.tar.xz"
  curl -fsSL "https://nodejs.org/dist/v$V/SHASUMS256.txt" | grep " $ARQ.tar.xz\$" | sha256sum -c -
  tar -xJf "$ARQ.tar.xz" && rm -f "$ARQ.tar.xz"
fi
export PATH="$NODE:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" # sem os programas do Windows
rm -rf "$LAB/repo" && mkdir -p "$LAB/repo"
tar -C "$ORIGEM" --exclude=./dados --exclude=./logs --exclude=./backups --exclude=./.git --exclude=node_modules --exclude=./desktop.ini -cf - . | tar -C "$LAB/repo" -xf -
cd "$LAB/repo"
# Checkout no Windows pode trazer CRLF: no Linux os arquivos de texto precisam de LF.
find . -path ./node_modules -prune -o -type f \( -name '*.js' -o -name '*.sh' -o -name '*.json' -o -name '*.md' -o -name dmk-wa -o -name VERSION -o -name NODE_VERSION \) -exec sed -i 's/\r$//' {} +
npm install --omit=dev --no-audit --no-fund --no-package-lock --loglevel=error
for f in instalar/*.sh ferramentas/dmk-wa; do bash -n "$f"; done && echo "Sintaxe dos scripts bash: ok"
echo "Node $(node -v) · testes em $LAB/repo"
node --test tests/*.test.js
