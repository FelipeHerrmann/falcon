#!/bin/bash
# Tela virtual com o gerenciador de janelas do XFCE, sem tocar na sessão de quem está usando o computador.
cd "$(dirname "$0")/.."; conf=$(mktemp -d); chmod 700 "$conf"; Xephyr :9 -screen 1366x768 -title "Teste do Falcon" >/dev/null 2>&1 & x=$!; sleep 1
DISPLAY=:9 XDG_CONFIG_HOME=$conf XDG_RUNTIME_DIR=$conf GNOME_KEYRING_CONTROL= dbus-run-session -- sh -c 'xfwm4 --compositor=off >/dev/null 2>&1 & sleep 2; xfconf-query -c xfwm4 -p /general/tile_on_move -n -t bool -s true; xfconf-query -c xfwm4 -p /general/borderless_maximize -n -t bool -s true; sleep .5; XDG_CONFIG_HOME= ELECTRON_RUN_AS_NODE=1 timeout 100 node_modules/electron/dist/electron '"${1:-tools/janela.mjs}" 2>/dev/null; r=$?
kill $x; sleep .5; for m in "$conf"/doc "$conf"/gvfs; do fusermount3 -u "$m" 2>/dev/null; done; rm -rf --one-file-system "$conf"; exit $r
