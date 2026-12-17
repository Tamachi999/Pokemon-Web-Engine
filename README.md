# Pokémon RPG Studio

Entorno web de desarrollo de videojuegos RPG 2D, basado en Phaser 4 y orientado a juegos de captura, exploración y combate de criaturas.

## Estado

- **Fase 0 — Investigación y preparación:** completada.
- **Fase 1 — Núcleo funcional:** implementada (prototipo jugable). Pendiente de confirmación visual en navegador real; ver `docs/DEVELOPMENT_LOG.md`.
- **Fase 2 — Biblioteca:** implementada (búsqueda, filtros, miniaturas, carga bajo demanda, importación PNG/WAV con metadatos y licencias, uso de recursos en el proyecto). Pendiente de comprobación manual en el móvil; ver `docs/TESTING.md`.

Incluye: aplicación web oscura, Phaser 4.3.0 integrado, mapa de tiles 20x15, personaje animado en cuatro direcciones, movimiento con WASD/flechas, colisiones, cámara con seguimiento, NPC interactivo (Guía Bruno), cartel, música en bucle, efectos de sonido y guardado local versionado.

La **Biblioteca** (pestaña superior) permite explorar los recursos incluidos con miniaturas, buscar y filtrar por categoría, etiqueta o favoritos, previsualizar imágenes/audio bajo demanda e importar archivos propios PNG (≤ 1024×1024 px; spritesheets 48×64 y tilesets 64×32 son usables en el juego) o WAV PCM 16 bits (≤ 120 s), con un máximo de 2 MB, licencia y atribución obligatorias y detección de duplicados por SHA-256. Los recursos importados se guardan en IndexedDB en el propio navegador (con respaldo en memoria si no está disponible) y pueden aplicarse al proyecto como música, sprite del protagonista o tileset del mapa; "Restaurar proyecto original" elimina esos ajustes.

## Requisitos

- Node.js >= 22.12 (probado con Node 26.14.0 en Termux/Android arm64).
- npm.

## Puesta en marcha

```bash
npm install
npm run dev
```

Abre `http://127.0.0.1:5173`. Para probar desde otro dispositivo de la misma red Wi-Fi:

```bash
npm run dev -- --host 0.0.0.0
# abrir http://IP_DEL_TELEFONO:5173
```

## Controles

**Táctiles / ratón (móvil):**
- **Cruceta** en pantalla: mantener pulsado para moverse en cuatro direcciones.
- **Botón Interactuar** (E): hablar con el NPC o leer el cartel de la casilla enfrentada. Mientras hay un diálogo abierto el personaje no se mueve; pulsa **Interactuar** o toca el cuadro/**Continuar ▸** para cerrarlo.

**Teclado (escritorio):**
- **W A S D** o **flechas**: movimiento en cuatro direcciones.
- **E** o **Espacio**: interactuar.

En ambos casos:
- **Guardar**: conserva posición, dirección y progreso en el navegador (`localStorage`).
- **Reiniciar**: borra el guardado y devuelve al punto de inicio.
- Pestaña **Biblioteca**: busca, filtra, marca favoritos, previsualiza, importa recursos y aplica música/sprite/tileset al proyecto. Mientras está abierta, el personaje no responde al teclado.

La música se activa tras la primera pulsación de tecla o toque, por la política de autoplay de los navegadores.

## Scripts

| Comando | Descripción |
|---|---|
| `npm run dev` | Servidor de desarrollo Vite |
| `npm run build` | Typecheck estricto + build de producción en `dist/` |
| `npm run preview` | Sirve el build de producción |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Pruebas unitarias Vitest |
| `npm run assets:generate` | Regenera los recursos originales y sus miniaturas en `public/assets/` |

## Estructura

```text
src/app/        interfaz (shell, pestañas, diálogos, biblioteca); no importa Phaser
src/engine/     adaptador Phaser 4, resolución de recursos y escena RPG
src/library/    catálogo, búsqueda/filtros, SHA-256, importación, almacenes y servicio de biblioteca
src/projects/   modelo de proyecto v1, validador, proyecto de ejemplo y ajustes (overrides)
src/storage/    guardado local versionado (codec puro + almacén)
src/assets/     manifiesto de la biblioteca inicial
src/shared/     utilidades puras (cuadrícula, emisor tipado)
tools/assets/   generador de recursos originales y miniaturas
tests/unit/     pruebas Vitest
docs/           especificación y seguimiento
public/assets/  recursos generados (MIT) y public/assets/thumbs/ miniaturas 128×128
```

## Documentación

- `AGENTS.md`: instrucciones permanentes para el agente.
- `PROMPT_INICIAL_OPENCODE.md`: primer mensaje para OpenCode.
- `docs/MASTER_PLAN.md`: especificación completa del producto.
- `docs/ARCHITECTURE.md`: arquitectura técnica y estructura implementada.
- `docs/ROADMAP.md`: fases, tareas y criterios de aceptación.
- `docs/DEVELOPMENT_LOG.md`: registro de desarrollo y evidencia de pruebas.
- `docs/DECISIONS.md`: decisiones técnicas registradas.
- `docs/TESTING.md`: estrategia y herramientas de prueba.

## Recursos y licencia

Código y recursos gráficos/sonoros originales bajo licencia MIT (`LICENSE`). Los recursos de `public/assets/` se generan con `tools/assets/generate-assets.mjs`; no se incluye material oficial de Pokémon. Los recursos que importe el usuario se guardan solo en su navegador (IndexedDB) y deben tener licencia y atribución declaradas (MIT, CC0, CC BY o CC BY-SA). El nombre del producto queda pendiente de revisión de marca antes de su distribución pública (D-011).
