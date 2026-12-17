# Pokémon RPG Studio

Entorno web de desarrollo de videojuegos RPG 2D, basado en Phaser 4 y orientado a juegos de captura, exploración y combate de criaturas.

## Estado

- **Fase 0 — Investigación y preparación:** completada.
- **Fase 1 — Núcleo funcional:** implementada (prototipo jugable). Pendiente de confirmación visual en navegador real; ver `docs/DEVELOPMENT_LOG.md`.
- **Fase 2 — Biblioteca:** no iniciada.

El prototipo de Fase 1 incluye: aplicación web oscura, Phaser 4.3.0 integrado, mapa de tiles 20x15, personaje animado en cuatro direcciones, movimiento con WASD/flechas, colisiones, cámara con seguimiento, NPC interactivo (Guía Bruno), cartel, música en bucle, efectos de sonido y guardado local versionado.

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

La música se activa tras la primera pulsación de tecla o toque, por la política de autoplay de los navegadores.

## Scripts

| Comando | Descripción |
|---|---|
| `npm run dev` | Servidor de desarrollo Vite |
| `npm run build` | Typecheck estricto + build de producción en `dist/` |
| `npm run preview` | Sirve el build de producción |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Pruebas unitarias Vitest |
| `npm run assets:generate` | Regenera los recursos originales de `public/assets/` |

## Estructura

```text
src/app/        interfaz (shell, diálogos, botones); no conoce Phaser
src/engine/     adaptador Phaser 4 y escena RPG
src/projects/   modelo de proyecto v1, validador y proyecto de ejemplo
src/storage/    guardado local versionado (codec puro + almacén)
src/assets/     manifiesto de la biblioteca inicial
src/shared/     utilidades puras (cuadrícula, emisor tipado)
tools/assets/   generador de recursos originales
tests/unit/     pruebas Vitest
docs/           especificación y seguimiento
public/assets/  recursos generados (licencia MIT)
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

Código y recursos gráficos/sonoros originales bajo licencia MIT (`LICENSE`). Los recursos de `public/assets/` se generan con `tools/assets/generate-assets.mjs`; no se incluye material oficial de Pokémon. El nombre del producto queda pendiente de revisión de marca antes de su distribución pública (D-011).
