# DEVELOPMENT_LOG.md — Registro de desarrollo

## Estado actual
- Proyecto: Pokémon RPG Studio.
- Versión de especificación: 1.0.
- Fase actual: Fase 1 — Núcleo funcional (implementada; verificación visual en navegador pendiente).
- Fase 0: COMPLETADA (2026-12-16).
- Fase 1: IMPLEMENTADA (2026-12-16), aceptación a falta de prueba manual en navegador real.
- Próxima fase sin iniciar: Fase 2 — Biblioteca.

## Decisiones confirmadas
- Editor completamente web.
- Biblioteca inicial incluida en el motor.
- Importación de recursos externos opcional.
- Phaser 4.3.0 como motor de ejecución (D-003).
- TypeScript 6.0.3, Vite 8.4.4 y Vitest 5.1.2 (D-004).
- Arquitectura modular y offline-first.
- Multijugador para una fase posterior.
- Persistencia Fase 1 en localStorage versionado (D-007); recursos originales generados (D-009); estructura de módulos (D-010); controles y límites del prototipo (D-012).

## Sesión 0 — Preparación documental
- Se creó la documentación inicial del proyecto.
- No se ha implementado código de aplicación.
- No se han ejecutado pruebas de software.

## Sesión 1 — Fase 0: investigación y preparación (2026-12-16)
- Entorno: Termux Android arm64, Node 26.14.0, npm 12.2.3, git 2.56.1.
- Versiones verificadas en npm: Phaser 4.3.0 (estable, MIT, 2026-12-10), Vite 8.4.4, TypeScript 7.0.2 / 6.0.3, Vitest 5.1.2.
- `typescript@7.0.2` no ejecuta en Termux (falta binario `@typescript/typescript-android-arm64`); se fijó `typescript@6.0.3`.
- Se inspeccionaron los tipos de Phaser 4.3.0 y la guía de migración 3→4; las APIs necesarias para la Fase 1 existen y no se usan pipelines personalizados.
- Archivos creados: `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `.gitignore`, `LICENSE`, `src/main.ts` (esqueleto inicial).
- Documentación actualizada: `docs/DECISIONS.md`, `docs/TESTING.md`, `docs/ROADMAP.md`.
- Pruebas ejecutadas: `npm run build` → correcto.
- Commit: `Fase 0: repositorio, stack fijado (Phaser 4.3.0, TS 6.0.3, Vite 8.4.4) y documentacion`.

## Sesión 2 — Fase 1: núcleo funcional (2026-12-16)
### Qué se hizo
- Generador determinista de recursos originales `tools/assets/generate-assets.mjs` (PNG con codificador propio y WAV PCM 16 bits mono 22050 Hz):
  - `tileset-overworld.png` (64x32, 8 tiles 16x16), `spritesheet-hero.png` y `spritesheet-villager.png` (48x64, 4 direcciones x 3 fotogramas), `audio-town-theme.wav` (8 s en bucle), `audio-interact.wav`, `audio-save.wav`.
- Manifiesto de biblioteca `src/assets/library.ts` con id, categoría, etiquetas, formato, dimensiones/duración, ruta, licencia MIT, atribución y versión.
- Modelo de proyecto v1 `src/projects/model.ts`, validador estricto `src/projects/validate.ts` y proyecto de ejemplo `src/projects/sampleProject.ts` (mapa ASCII 20x15, NPC Guía Bruno en (11,6), cartel en (14,4), spawn en (11,11)).
- Utilidades puras `src/shared/grid.ts` y `src/shared/emitter.ts`.
- Guardado `src/storage/saveCodec.ts` (serialización, validación, versión 1, `migrateSave`) y `src/storage/saveStore.ts` (almacén inyectable, `localStorage` en navegador, tolerante a cuota/errores).
- Motor: `src/engine/scenes/RpgScene.ts` (tilemap Phaser desde datos, colisiones, jugador Arcade con cuerpo en pies 10x8, 4 direcciones con WASD/flechas, animaciones, cámara con zoom 3 y seguimiento, NPC inmóvil, interacción E/Espacio, música en bucle al desbloquear audio, SFX, snapshot/reinicio) y `src/engine/rpgGame.ts` (fábrica Phaser + handle).
- App: `src/app/StudioApp.ts` + `src/app/styles.css` (shell oscuro, panel de diálogo, toast, botones Guardar/Reiniciar); `src/main.ts` y `index.html`.
- Pruebas: `tests/unit/grid.test.ts`, `emitter.test.ts`, `project.test.ts`, `save.test.ts`, `assets.test.ts`.

### Archivos principales creados/modificados
- `tools/assets/generate-assets.mjs`
- `public/assets/*` (6 archivos generados)
- `src/assets/library.ts`, `src/projects/{model,validate,sampleProject}.ts`, `src/shared/{grid,emitter}.ts`
- `src/storage/{saveCodec,saveStore}.ts`
- `src/engine/{events,rpgGame}.ts`, `src/engine/scenes/RpgScene.ts`
- `src/app/{StudioApp.ts,styles.css}`, `src/main.ts`, `index.html`
- `tests/unit/*.test.ts`
- `package.json` (+`@types/node@26.6.12`, script `assets:generate`), `tsconfig.json` (+types node), `vite.config.ts`, `vitest.config.ts`, `LICENSE`, `.gitignore`
- `docs/{DECISIONS,ARCHITECTURE,ROADMAP,TESTING,DEVELOPMENT_LOG}.md`, `README.md`

### Pruebas y resultados
- `npm run typecheck` → sin errores.
- `npm test` → 5 archivos, 49 pruebas, todas en verde (grid, emitter, modelo/validador, guardado/almacén, manifiesto/archivos PNG-WAV).
- `npm run build` → correcto (TS 6.0.3 + Vite 8.4.4). Bundle JS 1.574,65 kB (421,02 kB gzip), CSS 3,84 kB, recursos copiados a `dist/assets/`.
- `vite preview` + curl → index 200, bundle 200, los 6 recursos 200 con `image/png`/`audio/wav`.
- `npm run assets:generate` → regenera los 6 recursos y los tests de firma/dimensiones/duración pasan.

### Verificación pendiente (limitación del entorno)
- No hay Chromium/Firefox/Playwright disponibles en este Termux, por lo que **no se ha ejecutado el juego en un navegador real**. Queda pendiente comprobar manualmente con `npm run dev` (o `npm run preview`): render del tilemap, movimiento, colisiones, cámara, diálogo del NPC/cartel, audio tras la primera pulsación y guardado/recarga de partida.
- Para ejecutarlo desde el teléfono u otro dispositivo de la red: `npm run dev -- --host 0.0.0.0` y abrir `http://IP_DEL_TELEFONO:5173`.

### Riesgos y tareas pendientes
- Verificación visual/interactiva en navegador (arriba).
- El Service Worker/offline real no está implementado todavía (D-005).
- IndexedDB/OPFS pendientes para proyectos y biblioteca (Fase 2).
- La validación de guardado no comprueba que la posición guardada no esté dentro de un tile sólido (se confía en cambios posteriores del mapa; considerar comprobación al cambiar de mapa).
- El nombre del producto sigue pendiente de revisión de marca (D-011).
- E2E Playwright pendiente por limitaciones del entorno (D-008).

## Sesión 3 — Controles táctiles para móvil (2026-12-16)
- Motivo: el prototipo solo respondía a teclado y el usuario juega desde el móvil sin teclado.
- `RpgScene`: nuevo `virtualDirection` consultado en `update()` como alternativa al teclado; métodos `setVirtualDirection(dir | null)` y `triggerInteract()`.
- `RpgGameHandle` expone `setVirtualDirection` y `triggerInteract`; la UI sigue sin importar Phaser.
- `StudioApp`: cruceta táctil (4 botones con `pointerdown/up/cancel/lostpointercapture`, captura de puntero y seguimiento por `pointerId`) y botón circular **Interactuar**; se limpia el estado al perder el foco de la ventana. `touch-action: none` y `user-select: none` para evitar scroll/zoom accidental.
- `styles.css`: estilos de cruceta y botón de acción, adaptados a pantallas pequeñas; ayuda actualizada.
- Pruebas: `npm run typecheck`, `npm test` (49 en verde) y `npm run build` correctos. La interacción táctil concreta sigue pendiente de comprobación manual en el móvil (misma limitación de entorno: sin navegador automatizable en Termux).

## Sesión 4 — Diálogos bloqueantes y cierre explícito (2026-12-16)
- Correcciones reportadas al probar en móvil: (1) el jugador podía moverse durante un diálogo; (2) el texto de interacción permanecía visible demasiado tiempo.
- `RpgScene`: estado `dialogueOpen`. Mientras está abierto, `update()` anula la velocidad e ignora teclado/cruceta; `Interactuar`/`E`/`Espacio` cierra el diálogo. Al cerrar se emite `hud:dismiss`.
- Eventos: `hud:message` añade `blocking: boolean`; los diálogos de NPC/cartel son bloqueantes (`blocking: true`) y permanecen hasta que el jugador los cierra; los avisos del sistema (`blocking: false`, p. ej. "No hay nada que examinar aquí") se ocultan solos a los 3 s.
- `StudioApp`: el cuadro de diálogo muestra el botón **Continuar ▸** solo en diálogos bloqueantes y todo el cuadro es tocable para cerrarlo; se eliminó el temporizador de 9 s de los diálogos bloqueantes.
- `RpgGameHandle` expone `dismissDialogue()`. `resetToSpawn()` limpia `dialogueOpen` y `virtualDirection`.
- Pruebas: `npm run typecheck`, `npm test` (49 en verde) y `npm run build` correctos. Sigue pendiente la comprobación táctil manual en el móvil.

## Próxima tarea concreta
Tras confirmar manualmente la Fase 1 en navegador (incluidos los controles táctiles y el cierre de diálogos), iniciar la **Fase 2 — Biblioteca**: manifiesto consultable, categorías, etiquetas, búsqueda, filtros, miniaturas, carga bajo demanda e importación básica con metadatos/licencias.
