# PokéSurvivor Port

Edición de escritorio basada en la copia offline de [botgm/PokeSurvivor](https://github.com/botgm/PokeSurvivor), derivada de PokéSurvivor de JPTER78. El código y los recursos de la edición web están en [game](game).

[Descargas de PokéSurvivor Port](https://r1b2d1n2-glitch.github.io/pokesurvivor_port/)

## Jugar

- **Linux x64.** Descarga el AppImage desde Releases y dale permiso de ejecución. Si tu sistema carece de FUSE, ejecútalo con `--appimage-extract-and-run`.
- **Windows x64.** Descarga el EXE portátil desde Releases y ábrelo con doble clic. El ejecutable no está firmado.
- **Navegador.** Abre `game/index.html` desde una copia local del repositorio.

La partida se guarda en el dispositivo. Para llevarla a otro equipo, expórtala desde **Ajustes → Partida** e impórtala en el otro equipo.

## Compilar

Con Node.js 24 y npm, ejecuta desde la raíz en Linux x64:

```sh
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --linux AppImage --win portable --x64
```

La compilación descarga Electron y las herramientas de empaquetado. Los ejecutables aparecen en `release/` y funcionan sin conexión. Al subir una etiqueta `v*` a GitHub, el flujo de Releases compila y adjunta los dos ejecutables.

## Licencias y créditos

Consulta la [licencia del juego](game/LICENSE), la [licencia PolyForm Noncommercial](game/LICENSE-NONCOMMERCIAL.md) y los [créditos de los recursos](game/CREDITS.md). Se conservan las licencias y atribuciones del proyecto de origen.

## Mando

Conecta el mando, pulsa un botón y abre **Ajustes → Controles → Mando** para
comprobar la detección. Si aparece **Configurar botones**, puedes asignar confirmar,
volver, ataque anterior, ataque siguiente y pausa. Usa el stick izquierdo o la
cruceta para moverte y navegar cuando el dispositivo los exponga.

Con el mapeo estándar, A (Xbox) o × (PlayStation) confirma, B o ○ vuelve,
LB/RB o L1/R1 cambia de ataque y Start u Options pausa o reanuda.
En Flatpak, el acceso a los mandos requiere Flatpak 1.15.6 o posterior.

## Monedas y tickets

En **Ajustes → Partida → Monedas y tickets** puedes añadir monedas, tickets ×1 y tickets ×10 a tu partida local. Las cantidades quedan guardadas y están disponibles en Mejoras y Gacha.

## Cooperativo y tienda

En **Multijugador local → Mismo dispositivo**, cada jugador elige un Pokémon de
la colección y su skin. Después se elige **Mazmorra** o **Arena · Supervivencia de
jefes**. En PC, P1 se mueve con WASD y cambia de poder con 1–4 o Q/E. P2 se
mueve con las flechas y cambia de poder con 1–4 del teclado numérico o
coma/punto. Cada jugador también puede pulsar sus poderes en su barra.
Con dos mandos compatibles, se asignan por orden de conexión y cada jugador
usa LB/RB en el suyo. En móvil o tableta, gira la pantalla y usa los dos
joysticks táctiles, uno a cada lado.

### Conectar por LAN

En la aplicación de Windows, Linux o macOS, abre **Multijugador local → Red
local (LAN) → Crear sala**. El servidor arranca dentro de la aplicación.
En otro ordenador, el invitado puede pegar el enlace en **Unirse a sala**.
En móvil, abre el enlace desde el navegador del dispositivo.

Para alojar una partida desde la copia web:

1. Con Node.js instalado, ejecuta desde la raíz del repositorio:

   ```sh
   node game/tools/lan.cjs
   ```

2. Desde el navegador del anfitrión, abre [http://localhost:8765/](http://localhost:8765/).
   Entra en **Multijugador local → Red local (LAN) → Crear sala**.
3. En el segundo ordenador o móvil, abre el enlace que aparece en la sala.
   Con ambos dispositivos en la misma red, selecciona **Multijugador local →
   Red local (LAN) → Unirse a sala** y usa el código de seis caracteres del
   anfitrión. La consola del servidor también enumera las direcciones locales.
4. Cada jugador elige su Pokémon y su skin y pulsa **Marcar como listo**. El
   anfitrión selecciona el modo y pulsa **Empezar partida**. Cada pantalla
   muestra los poderes de su jugador. Pulsa una carta, usa **1–4** para ir a
   un poder concreto o recorre los poderes con **Q/E** o **LB/RB**.

El servidor sirve la misma versión a ambos clientes. El juego del anfitrión ejecuta el combate y transmite la vista en un flujo de vídeo separado de los
controles y de las decisiones. La transmisión intenta mantener hasta 60 FPS y
reduce la resolución si le cuesta enviar los fotogramas a tiempo. En caso de abandonar
el invitado, el anfitrión puede seguir jugando. Los resultados acreditan las
recompensas una sola vez por partida. En el mismo dispositivo las dos
aportaciones van al saldo compartido. En LAN se acreditan en el guardado de
cada dispositivo. Si tu partida anterior está guardada en la edición de
escritorio o en un archivo local, puedes llevarla al navegador LAN con
**Ajustes → Partida → Exportar/Importar**.

Si 8765 está ocupado, puedes elegir otro puerto, por ejemplo
`PORT=9000 node game/tools/lan.cjs`. Abre la dirección que el servidor indique.
También puedes iniciar el servidor desde una copia de la carpeta `game`
ejecutando `node tools/lan.cjs` en esa carpeta.

### Comprar y equipar colores

Abre **Tienda** desde el menú principal. Hay ocho ofertas de color y se
renuevan a la hora en punto y a la media según el reloj del dispositivo.
El precio se descuenta de las monedas guardadas. Puedes elegir un color
comprado desde la ficha del Pokémon, el selector del compañero o la selección
de cada jugador del cooperativo.
