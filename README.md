# Control Remoto iPhone

El iPhone (o cualquier celular) como touchpad, teclado y control multimedia de una Mac o una PC, por WiFi.
En la computadora corre una app mínima; en el iPhone no se instala nada: se abre una página en Safari.

## En la Mac (una sola vez)

1. Abrí `Control-Remoto-iPhone-Mac.dmg` y arrastrá la app a **Aplicaciones**.
2. Primer arranque: la app no está firmada por Apple, así que macOS la frena.
   - Clic derecho sobre la app → **Abrir** → **Abrir**.
   - Si no aparece esa opción (macOS 15 o más nuevo): intentá abrirla, y después **Ajustes del Sistema → Privacidad y seguridad → Abrir igualmente**.
   - Si dice que "está dañada": en Terminal `xattr -cr "/Applications/Control Remoto iPhone.app"` y abrila de nuevo.
3. Aceptá el permiso de **Accesibilidad** (Ajustes del Sistema → Privacidad y seguridad → Accesibilidad → activar la app). Sin eso macOS no deja mover el mouse ni escribir.
4. Si macOS pregunta si permitís **conexiones entrantes**, tocá *Permitir*.
5. En la ventana tocá **Probar**: debería moverse el puntero un poquito y escribir un texto de prueba.

## En el iPhone

1. Con la cámara, apuntá al código QR de la ventana de la app (o escribí el enlace en Safari).
2. En Safari: **Compartir → Agregar a inicio**. Queda como una app a pantalla completa.
3. Iphone y Mac deben estar en la misma red WiFi.

## Uso

| Gesto | Acción |
|---|---|
| Un dedo | Mover el puntero |
| Tocar | Clic |
| Tocar y enseguida arrastrar | Arrastrar |
| Dos dedos (deslizar) | Scroll |
| Dos dedos (tocar) | Clic derecho |
| Pellizcar | Zoom (⌘ + / ⌘ −) |
| Tres dedos (deslizar) | Mission Control / App Exposé / cambiar de escritorio |
| Tres dedos (tocar) | Buscar / definición |

Botón de teclado: abre el teclado del iPhone y una fila con Esc, Tab, ⌘, Ctrl, ⌥, ⇧ y flechas.
Botón de multimedia: reproducir/pausa, anterior/siguiente, volumen, ±10 s, pantalla completa y atajos de Stremio (CC, subtítulos, audio, tamaño, retraso).

## La app de la computadora

- Interruptor grande: enciende o apaga el control remoto.
- Cerrar la ventana **no** apaga nada: la app sigue en la barra de menú (en Windows, en la bandeja). Desde ahí se enciende, apaga o se vuelve a mostrar la ventana.
- En Mac, ⌘Q también solo la esconde. Se cierra del todo desde el ícono de la barra de menú → *Cerrar del todo* (o al apagar la Mac).
- *Abrir al iniciar la Mac*: arranca sola, sin ventana. Conserva el último estado del interruptor.
- *Enlace nuevo*: cambia la clave; los enlaces viejos dejan de funcionar.

## Seguridad

- El enlace lleva una clave secreta; sin ella el servidor responde 403.
- Solo se acepta un celular a la vez (el nuevo reemplaza al anterior).
- Cualquiera en tu misma red que tenga el enlace puede controlar la computadora: no lo compartas. Apagá el interruptor cuando no lo uses.
- No hay cifrado (HTTP en red local).

## Desarrollo

```
npm install
npm start            # abre la app (Windows o Mac)
npm test             # prueba el servidor y el protocolo
npm run icons        # regenera íconos
```

El flujo `.github/workflows/mac.yml` compila la app universal (Intel + Apple Silicon) en un Mac de GitHub, la firma localmente (ad hoc), arma `.zip` y `.dmg`, y corre las pruebas del motor de Mac.

## Actualizaciones

- La app busca sola una versión nueva al abrir (y cada 6 horas). Si hay una, aparece **Actualizar y reiniciar** en la ventana y en el menú de la barra.
- Se descarga solo el contenido de la app (unos 100 KB), se verifica su huella SHA-256 y se aplica al reiniciar. Si la versión nueva falla al arrancar 3 veces seguidas, se descarta y se vuelve a la instalada.
- Cambios que tocan el programa base (Electron) piden reinstalar con el `.dmg`; la app lo avisa.
- Requiere que las versiones sean legibles desde GitHub sin iniciar sesión (repositorio público).

### Publicar una versión nueva

1. Subir `version` en `package.json`.
2. `git tag vX.Y.Z` y `git push origin vX.Y.Z`: GitHub compila en un Mac, prueba el motor y publica `.dmg`, `.zip`, `update.zip` y `update.json`.

## Íconos

[Lucide](https://lucide.dev), licencia ISC (`assets/lucide-LICENSE.txt`). Van incrustados en `web/index.html` y `ui/index.html`.
