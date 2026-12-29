#!/bin/bash
# Prueba en Mac (CI), desde afuera de la app: inicio con el sistema, cerrar = esconder, y cierre total solo desde la barra de menú.
# Uso: tools/test-mac-inicio.sh <ruta de la .app> <carpeta de resultados>
OUT="$2"; mkdir -p "$OUT"
NAME="Control Remoto iPhone"; APP="/Applications/$NAME.app"; BIN="$APP/Contents/MacOS/$NAME"
PLIST="$HOME/Library/LaunchAgents/com.valen.controlremotoiphone.inicio.plist"
FAIL=0
rm -rf "$APP"; ditto "$1" "$APP"
cat > /tmp/ventanas.swift <<'S'
import CoreGraphics
let pid = Int(CommandLine.arguments[1])!
let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
print(l.filter { ($0["kCGWindowOwnerPID"] as? Int) == pid && ($0["kCGWindowLayer"] as? Int) == 0 }.count)
S
swiftc /tmp/ventanas.swift -o /tmp/ventanas
pid() { pgrep -f "^$BIN" | head -1; }
is() { if [ "$2" = "$3" ]; then echo "OK    $1"; else echo "FALLA $1 (esperaba $3, dio $2)"; FAIL=1; fi; }
estado() { # nombre, ventanas, tipo
  P="$(pid)"; [ -n "$P" ] || { echo "FALLA $1: la app no está abierta"; FAIL=1; return; }
  is "$1: ventanas a la vista" "$(/tmp/ventanas "$P")" "$2"
  is "$1: en el Dock" "$(lsappinfo info -only ApplicationType "$P" | grep -c Foreground)" "$3"
  is "$1: el control responde" "$(curl -s -o /dev/null -m 3 -w '%{http_code}' http://127.0.0.1:8787/)" "403"
}

CR_TEST_DIR="$OUT" CR_TEST_LOGIN=1 CR_TEST_SKIPTEST=1 "$BIN" > "$OUT/activar.txt" 2>&1 &
for i in $(seq 30); do sleep 1; [ -f "$OUT/estado.json" ] && break; done; sleep 3
is "la opción crea el inicio automático" "$(plutil -lint -s "$PLIST" && echo si)" "si"
is "la app de prueba se cerró" "$(pid)" ""

launchctl bootstrap "gui/$(id -u)" "$PLIST"; sleep 8
estado "arranque con el sistema" 0 0
"$BIN" --hidden; sleep 1
estado "segundo arranque automático" 0 0
open -a "$APP"; sleep 3
estado "abrirla a mano" 1 1
screencapture -x "$OUT/abierta.png"
osascript -e "tell application \"$NAME\" to quit"; sleep 2
estado "Salir / Cmd+Q" 0 0
open -a "$APP"; sleep 3
osascript -e "tell application \"System Events\" to tell process \"$NAME\" to click (first button of window 1 whose subrole is \"AXCloseButton\")"; sleep 2
estado "botón rojo" 0 0
osascript -e "tell application \"System Events\" to tell process \"$NAME\"
click menu bar item 1 of menu bar 2
delay 1
click menu item \"Cerrar del todo\" of menu 1 of menu bar item 1 of menu bar 2
end tell"; sleep 3
is "Cerrar del todo la cierra" "$(pid)" ""
sleep 5; is "y no vuelve sola" "$(pid)" ""
launchctl kickstart "gui/$(id -u)/com.valen.controlremotoiphone.inicio"; sleep 6
kill "$(pid)"; sleep 3
is "el sistema puede cerrarla (SIGTERM)" "$(pid)" ""
launchctl bootout "gui/$(id -u)/com.valen.controlremotoiphone.inicio" 2>/dev/null
exit $FAIL
