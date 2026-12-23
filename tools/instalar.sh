#!/bin/bash
# Instala (ou atualiza) o navegador só para o usuário atual, sem sudo.
set -euo pipefail
origem="$(cd "$(dirname "$0")/.." && pwd)"
destino="$HOME/.local/opt/navegador-leve"
menu="$HOME/.local/share/applications"
if [ "$origem" = "$destino" ]; then echo "Rode a partir da pasta do projeto."; exit 1; fi
mkdir -p "$(dirname "$destino")" "$menu"
# As primeiras linhas trazem a versão do Falcon, que muda sempre e não afeta o motor.
sem_versao() { sed '1,12{/"version"/d}' "$1/package-lock.json" 2>/dev/null; }
# Mesmo motor já instalado: troca só o código. Pode ser feito com o navegador aberto; vale na próxima abertura.
if [ -x "$destino/navegador-leve" ] && cmp -s <(sem_versao "$origem") <(sem_versao "$destino") && cmp -s "$origem/node_modules/electron/dist/version" "$destino/node_modules/electron/dist/version"; then
  rm -rf "$destino/src.novo" "$destino/src.antigo"
  cp -a "$origem/src" "$destino/src.novo"
  mv "$destino/src" "$destino/src.antigo" && mv "$destino/src.novo" "$destino/src"
  rm -rf "$destino/src.antigo"
  cp -a "$origem"/{tools,package.json,package-lock.json,README.md} "$destino/"
else
rm -rf "$destino.novo"
mkdir "$destino.novo"
cp -a "$origem"/{src,tools,node_modules,package.json,package-lock.json,README.md} "$destino.novo/"
rm -rf "$destino"
mv "$destino.novo" "$destino"
fi
icones="$HOME/.local/share/icons/hicolor/scalable/apps"
mkdir -p "$icones"
cp "$origem/src/icon.svg" "$icones/falcon-navegador.svg"
cat > "$destino/navegador-leve" <<'D'
#!/bin/sh
# Em HD, ler o programa inteiro em sequência antes de abrir é mais rápido do que aos pedaços.
aqui="$(dirname "$(readlink -f "$0")")"
app="$aqui/node_modules/electron/dist"
na_ram=$(vmtouch "$app/electron" 2>/dev/null | awk '/Resident Pages/ { gsub("%", "", $NF); print int($NF) }')
if [ "${na_ram:-0}" -lt 60 ]; then
  cat "$app/electron" "$app/resources.pak" "$app/icudtl.dat" "$app"/*.bin "$app"/*.so "$app/locales/pt-BR.pak" >/dev/null 2>&1
fi
exec "$app/electron" "$aqui" "$@"
D
chmod +x "$destino/navegador-leve"
cat > "$menu/navegador-leve.desktop" <<D
[Desktop Entry]
Type=Application
Name=Falcon
Comment=Navegador rápido com bloqueador de anúncios
Exec="$destino/navegador-leve" %U
Icon=falcon-navegador
Terminal=false
Categories=Network;WebBrowser;
MimeType=x-scheme-handler/http;x-scheme-handler/https;text/html;
Keywords=falcon;leve;web;internet;navegador;browser;
StartupWMClass=navegador-leve
D
update-desktop-database "$menu" 2>/dev/null || true
echo "Instalado em $destino. Se o navegador estiver aberto, feche e abra."
