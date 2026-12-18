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
- Versiones verificadas en npm: Phaser 4.3.0 (estable, 2026-12-10), Vite 8.4.4, TypeScript 7.0.2 / 6.0.3, Vitest 5.1.2.
- `typescript@7.0.2` no ejecuta en Termux (falta binario `@typescript/typescript-android-arm64`); se fijó `typescript@6.0.3`.
- Se inspeccionaron los tipos de Phaser 4.3.0 y la guía de migración 3→4; las APIs necesarias para la Fase 1 existen y no se usan pipelines personalizados.
- Archivos creados: `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `.gitignore`, `src/main.ts` (esqueleto inicial).
- Documentación actualizada: `docs/DECISIONS.md`, `docs/TESTING.md`, `docs/ROADMAP.md`.
- Pruebas ejecutadas: `npm run build` → correcto.
- Commit: `Fase 0: repositorio, stack fijado (Phaser 4.3.0, TS 6.0.3, Vite 8.4.4) y documentacion`.

## Sesión 2 — Fase 1: núcleo funcional (2026-12-16)
### Qué se hizo
- Generador determinista de recursos originales `tools/assets/generate-assets.mjs` (PNG con codificador propio y WAV PCM 16 bits mono 22050 Hz):
  - `tileset-overworld.png` (64x32, 8 tiles 16x16), `spritesheet-hero.png` y `spritesheet-villager.png` (48x64, 4 direcciones x 3 fotogramas), `audio-town-theme.wav` (8 s en bucle), `audio-interact.wav`, `audio-save.wav`.
- Manifiesto de biblioteca `src/assets/library.ts` con id, categoría, etiquetas, formato, dimensiones/duración, ruta y versión.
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
- `package.json` (+`@types/node@26.6.12`, script `assets:generate`), `tsconfig.json` (+types node), `vite.config.ts`, `vitest.config.ts`, `.gitignore`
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

## Sesión 5 — Fase 2: Biblioteca (2026-12-16)
### Qué se hizo
- **Manifiesto y miniaturas:** `src/assets/library.ts` añade `ResourceFormat` y `thumbnailPath` a los 6 recursos incluidos. `tools/assets/generate-assets.mjs` genera además 6 miniaturas 128×128 en `public/assets/thumbs/` (imágenes escaladas y ondas estilizadas para audio). `npm run assets:generate` ejecutado de nuevo.
- **Dominio de biblioteca (`src/library/`):**
  - `model.ts` y `catalog.ts`: `LibraryItem` común para incluidos e importados, `ImportedResourceRecord` v1 y etiquetas de categoría.
  - `query.ts`: normalización sin mayúsculas/tildes, etiquetas limpias sin duplicados, búsqueda por nombre/descripción/ID/categoría/etiquetas y filtros combinables (categoría, etiqueta, solo favoritos).
  - `sha256.ts`: SHA-256 puro en JavaScript (sin Web Crypto, válido en HTTP por LAN) para detectar duplicados.
  - `importResource.ts`: inspección por firma binaria y cabeceras (PNG con IHDR ≤ 1024×1024 px; WAV PCM 16 bits, 1–2 canales, 8000–48000 Hz, ≤ 120 s; máximo 2 MB), detección de spritesheet 48×64 y tileset 64×32, validación de metadatos (nombre, categoría, descripción y etiquetas máx. 8), slug/ID `imp-<slug>` y validación estricta de registros leídos de almacenamiento.
  - `stores.ts` e `indexedDbStore.ts`: almacén IndexedDB `pokemon-rpg-studio` v1 con `resources` (Blob incluido) y `project-overrides`; alternativa `MemoryLibraryStore`.
  - `favorites.ts`: favoritos en `localStorage` (`pokemon-rpg-studio:library:favorites`) con JSON validado; es preferencia de UI, no dato de proyecto.
  - `libraryService.ts`: carga inicial con respaldo en memoria si IndexedDB falla, importación con deduplicación (importados e incluidos), bloqueo de borrado de recursos en uso, persistencia de ajustes y descarte de ajustes huérfanos.
- **Proyecto (`src/projects/`):** `overrides.ts` (tres ranuras: música, sprite del protagonista y tileset del mapa, con requisitos estrictos de compatibilidad, reasignación de animaciones de caminar del jugador, saneado y parseo) y `resources.ts` (`collectProjectResourceIds` para cargar todos los recursos referenciados). El proyecto base y el validador no se modifican: los ajustes se aplican en tiempo de ejecución.
- **Motor (`src/engine/`):** `resourceSource.ts` con `EngineResourceSource`/`ResourceResolver` y resolvedor por defecto del manifiesto; `RpgScene` carga los recursos del proyecto mediante el resolvedor inyectado (incluidos por ruta, importados por blob URL), muestra diálogo bloqueante si falta alguno; `setInputEnabled(false)` detiene movimiento, entrada y música del juego mientras la biblioteca está visible y `setInputEnabled(true)` reanuda la música y refresca la escala; `removeCapture` permite escribir en buscador y formularios. `inputEnabled` inicial se pasa en los datos de escena (la escena aún no existe al construir `Phaser.Game`) y se sincroniza en `game:ready`.
- **Aplicación (`src/app/`):** `StudioApp` con pestañas **Jugar / Biblioteca**, barra de herramientas solo en Jugar, inicialización asíncrona, aviso si IndexedDB no está disponible, aplicación de ajustes con reinicio de Phaser conservando snapshot (posición/flags) y botón "Restaurar proyecto original". `LibraryView` (solo DOM, `textContent` para datos del usuario): lista con buscador, chips de categoría y etiqueta, contador, filtro de favoritos, tarjetas con miniaturas perezosas, detalle con vista previa bajo demanda, metadatos, favoritos, acciones de uso por ranura y borrado de importados, y flujo de importación en dos pasos (archivo → formulario). `thumbnails.ts` genera miniaturas 128×128 con canvas 2D. `styles.css`: regla global `[hidden]`, estilos de pestañas, biblioteca, chips, detalle, formulario y ajustes móviles. `index.html` y `main.ts` actualizados ("Fase 2: Biblioteca" y arranque asíncrono con mensaje de error).
- **Pruebas nuevas:** `tests/unit/sha256.test.ts` (vectores FIPS), `libraryQuery.test.ts` (normalización, filtros, catálogo), `libraryImport.test.ts` (inspección PNG/WAV real y corruptos, metadatos, parseo de registros, `LibraryService`), `projectOverrides.test.ts` (aplicación, compatibilidad, persistencia, recursos necesarios), `libraryStores.test.ts` (favoritos, almacén en memoria, detección de IndexedDB, resolvedor incluido) y ampliación de `assets.test.ts` (miniaturas 128×128 existentes).

### Archivos principales creados/modificados
- Nuevos: `src/library/{model,catalog,query,sha256,importResource,stores,indexedDbStore,favorites,libraryService}.ts`, `src/projects/{overrides,resources}.ts`, `src/engine/resourceSource.ts`, `src/app/{LibraryView,thumbnails}.ts`, `public/assets/thumbs/*.png` (6), `tests/unit/{sha256,libraryQuery,libraryImport,projectOverrides,libraryStores}.test.ts`.
- Modificados: `src/assets/library.ts`, `src/engine/{rpgGame.ts,scenes/RpgScene.ts}`, `src/app/{StudioApp.ts,styles.css}`, `src/main.ts`, `index.html`, `tools/assets/generate-assets.mjs`, `tests/unit/assets.test.ts`, `docs/{DEVELOPMENT_LOG,DECISIONS,ROADMAP,ARCHITECTURE,TESTING}.md`, `README.md`.

### Pruebas y resultados
- `npm run typecheck` → sin errores.
- `npm test` → 10 archivos, 109 pruebas, todas en verde.
- `npm run build` → correcto; `dist/index.html` 0,47 kB, CSS 15,21 kB (3,72 kB gzip), JS 1.622,24 kB (435,18 kB gzip); 6 miniaturas copiadas a `dist/assets/thumbs/`.
- Servidor de desarrollo Vite activo (puerto 5173, `0.0.0.0`): `/` 200 y las 6 miniaturas 200 `image/png`.
- `vite preview` (build de producción, puerto 4174): index 200, bundle JS 200, `assets/thumbs/audio-save.png` 200 `image/png`, `assets/tileset-overworld.png` 200.

### Verificación pendiente (limitación del entorno)
- Sin navegador automatizable en Termux: la Fase 2 está **implementada y probada en lógica/compilación**, pero falta la comprobación manual en el móvil. Lista de comprobación en `docs/TESTING.md` (sección "Verificación manual pendiente de la Fase 2"): búsqueda/filtros/favoritos, detalle y audio, importación PNG/WAV con errores y duplicados, persistencia real en IndexedDB tras recargar, aplicar música/sprite/tileset y restaurar, borrado bloqueado en uso, y escritura con teclado sin mover al personaje.
- En el log de Vite se registró un aviso `WebGL Context lost. Renderer disabled` durante recargas en caliente; comprobar si aparece también al volver del segundo plano en el móvil.

### Riesgos y tareas pendientes
- IndexedDB real, canvas (`toDataURL`), blob URLs y el cambio de textura/audio en Phaser tras aplicar ajustes solo pueden verificarse en navegador.
- Los WAV importados no generan miniatura de forma de onda (icono de respaldo); no hay edición de metadatos ni exportación de recursos importados (Fase 7).
- Sin sincronización entre pestañas: IndexedDB puede quedar bloqueada por otra pestaña (se muestra error/aviso y se usa respaldo en memoria en la sesión).
- Service Worker/offline completo pendiente (D-005).

## Sesión 6 — Eliminación de la parte legal (2026-12-16)
- Motivo: el usuario pidió eliminar toda la parte legal del proyecto.
- **Código y configuración:**
  - Eliminado el archivo `LICENSE` y el campo `license` de `package.json` (y de la entrada raíz de `package-lock.json`). Los campos `license` de las dependencias en `package-lock.json` se conservan porque son metadatos de npm de esos paquetes.
  - Eliminados del modelo y de la UI: `ResourceLicense`, `license`, `attribution`, `rightsConfirmed`, `RESOURCE_LICENSES`, `LICENSE_OPTIONS`, `isResourceLicense`, el selector de licencia, el campo de atribución, la casilla de confirmación de derechos y los estilos `.lib-check`. La importación exige ahora solo nombre y categoría; descripción y etiquetas siguen siendo opcionales.
  - `parseImportedRecord` sigue ignorando campos desconocidos, por lo que los registros guardados antes (con `license`/`attribution`) se cargan sin perder datos; se añadió una prueba para ello.
- **Documentación:** eliminada la decisión D-011 (marca); D-003, D-009 y D-013 sin referencias legales; limpieza equivalente en `README.md`, `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/MASTER_PLAN.md`, `docs/ROADMAP.md` y `docs/TESTING.md`. La numeración de decisiones mantiene el hueco de D-011 para no renumerar el historial.
- **Pruebas:** `npm run typecheck` sin errores; `npm test` 10 archivos / 110 pruebas en verde; `npm run build` correcto.

## Sesión 7 — Importación de sonidos ampliada (2026-12-16)
- Motivo: el usuario informó de que "no deja añadir sonidos". Causas detectadas en el código: el selector solo aceptaba `.png,.wav,image/png,audio/wav` (en Android los audios comunes como MP3/M4A quedaban ocultos o bloqueados), el límite era de 2 MB para todo (un WAV estéreo de 44,1 kHz supera 2 MB a partir de ~11 s) y el WAV se restringía a PCM de 16 bits con 48 kHz.
- **Formatos:** `ResourceFormat` admite `png`, `wav`, `mp3`, `ogg`, `m4a` y `flac`; helpers puros `isAudioFormat` y `formatMimeType` en `src/assets/library.ts`.
- **Validación pura (`importResource.ts`):** PNG ≤ 1024×1024 px y 2 MB; audio ≤ 24 MB y 120 s. WAV: PCM de 8/16/24/32 bits o coma flotante de 32 bits, 1–2 canales, 8000–96000 Hz, con soporte de `WAVE_FORMAT_EXTENSIBLE`. MP3 con o sin ID3; OGG solo Vorbis/Opus; FLAC con cabecera STREAMINFO; M4A/MP4 solo si tiene pista de audio y ninguna de vídeo (se rechaza MP4 de vídeo). El selector usa `accept` con `audio/*` y extensiones.
- **Navegador (`LibraryView.ts`):** al elegir un audio se crea un blob URL temporal y se comprueba con un elemento `Audio` que el navegador puede decodificarlo y se mide su duración (límite 120 s); si falla o tarda más de 8 s se rechaza con un mensaje claro. La duración medida se envía a `LibraryService.importResource` (`durationSeconds`) y se persiste; los WAV siguen calculando la duración en la inspección pura. El formulario muestra el formato y la duración reales.
- **Archivos modificados:** `src/assets/library.ts`, `src/library/importResource.ts`, `src/library/libraryService.ts`, `src/app/LibraryView.ts`, `tests/unit/libraryImport.test.ts`, `README.md`, `docs/{DECISIONS,ARCHITECTURE,ROADMAP,TESTING,DEVELOPMENT_LOG}.md`.
- **Pruebas:** `npm run typecheck` sin errores; `npm test` 10 archivos / 116 pruebas en verde (nuevas pruebas de WAV 8/24/32 bits, float, extensible, MP3, OGG Vorbis/Opus, FLAC, M4A, rechazo de MP4 con vídeo, duración medida y tipos MIME); `npm run build` correcto.
- **Verificación pendiente en móvil:** confirmar que el selector de Android muestra archivos de audio, importar un MP3/OGG/M4A/WAV real (incluido uno > 2 MB), reproducirlo con "Escuchar" y usarlo como música del juego. Formatos no cubiertos (p. ej. AAC/ADTS crudo o AMR) se rechazan con mensaje de formato no admitido.

## Sesión 8 — Requisito futuro anotado: integración con PokéAPI (2026-12-16)
- El usuario indicó, para más adelante, que el motor se conectará a PokéAPI para descargar recursos; el cliente descargará solo los que necesite, agrupados por categoría y generación, y el motor incluirá unos pocos recursos de PokéAPI de inicio.
- Solo se actualizó la documentación (sin cambios de código ni dependencias): nueva decisión D-014 en `docs/DECISIONS.md`, sección pendiente en `docs/ROADMAP.md` y notas de arquitectura en `docs/ARCHITECTURE.md` (secciones renumeradas: límites de persistencia pasa a 14).
- Pruebas: no aplica (solo documentación); el estado de código sigue en el commit `392dfff`.

## Sesión 9 — Fase 3: Editor de mapas (2026-12-16)
- Motivo: implementar la Fase 3 del roadmap ("Editor de mapas") según el diseño de D-015.
- **Modelo y validación (`src/projects/`):** formato v2 (`PROJECT_FORMAT_VERSION = 2`) con `connections` por mapa; `migrateProject` (v1 → v2), `parseProject` y `validateProject(value, knownResources)` con recursos conocidos (incluidos los importados), capas únicas, colisiones en todas las capas y comprobación cruzada de conexiones (destino existente, dentro de límites, transitable y libre); `assertValidProject` usa `parseProject`. Nuevo helper puro `connections.ts` (`connectionForExit`). El proyecto de ejemplo incluye `connections: []`.
- **Lógica del editor (`src/editor/mapOps.ts`):** operaciones puras e inmutables con límites (1–64 por lado, hasta 8 capas, nombres y textos acotados): crear/renombrar/borrar/redimensionar/elegir mapa inicial; añadir/eliminar/mover capas; pintar/borrar tiles; normalizar selección, copiar y pegar; alternar colisiones del tileset; crear/editar/mover/eliminar NPC y carteles; mover inicio; crear/eliminar conexiones. Rechazan cualquier cambio que deje el proyecto inválido.
- **Persistencia:** `studioDb.ts` abre `pokemon-rpg-studio` en versión 2 añadiendo el almacén `projects` y conservando `resources` y `project-overrides`; `indexedDbStore.ts` se refactorizó sobre ese helper. Nuevo contrato `ProjectStore`, `MemoryProjectStore` (respaldo de sesión) e `IndexedDbProjectStore` (valida con `parseProject` contra los recursos conocidos y devuelve `null` si el registro no es válido).
- **Editor visual (`src/app/MapEditorView.ts`):** canvas 2D táctil con zoom 12–40 px/casilla, cuadrícula, composición multicapa y "Aislar capa", superposición de sólidos, marcadores de inicio/NPC/cartel, flechas de conexiones y rectángulo de selección; tiles dibujados desde la imagen del tileset de la biblioteca (con el ajuste aplicado) y marcador de respaldo si falta. Paleta con estado sólido/transitable, gestión de mapas (seleccionar, crear, renombrar, redimensionar, inicial, borrar), capas, formularios de NPC (spritesheet, dirección, fotograma, diálogo) y carteles, dirección inicial, conexiones, portapapeles en memoria, validación continua, aviso de cambios sin guardar, "Guardar", "Probar mapa" y "Descartar". Sin `innerHTML` con datos del usuario.
- **Aplicación (`src/app/StudioApp.ts`, `styles.css`):** pestaña **Mapa** (Jugar / Mapa / Biblioteca), carga del proyecto guardado con los recursos conocidos al arrancar (o el de ejemplo si no hay válido), respaldo en memoria con aviso, `baseProject` mutable, "Guardar"/"Probar mapa" persisten, borran la partida guardada y remontan Phaser (`startMapId` en la vista previa, con toast), la biblioteca y sus ajustes se aplican sobre el proyecto editado guardado y la vista de mapa se añade al shell. Estilos `.ed-*` para móvil.
- **Motor (`src/engine/`):** `RpgScene` crea una capa de tilemap por capa del mapa con colisiones en todas, límites físicos por mapa, `startMapId`, y `travelThrough()` al pisar el borde con conexión (reconstruye capas, NPCs, colisionadores y límites conservando flags y música; coloca al jugador en la casilla destino mirando en la dirección de salida; mensaje HUD no bloqueante). El snapshot guarda el `mapId` actual y se puede guardar/cargar en mapas conectados.
- **Pruebas:** nuevos `tests/unit/mapOps.test.ts` (operaciones de mapas, capas, pintura, selección/portapapeles, colisiones, NPC/carteles/inicio, conexiones, validador multicapa y conexiones, migración v1→v2, `connectionForExit`) y `tests/unit/projectStore.test.ts` (`MemoryProjectStore`: aislamiento por copia, rechazo de recursos desconocidos, recurso importado conocido).
- **Documentación:** D-015 en `docs/DECISIONS.md` (escrita antes de la UI); `docs/ARCHITECTURE.md` (estructura Fases 1–3, modelo v2, persistencia y flujo del editor en sección 15); `docs/ROADMAP.md` (Fase 3 marcada como implementada con verificación manual pendiente); `docs/TESTING.md` (herramientas y lista de verificación manual de la Fase 3); `README.md`.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 12 archivos / 139 pruebas en verde; `npm run build` correcto; servidor Vite de desarrollo responde 200.
- **Verificación pendiente en móvil:** Termux no permite automatizar el navegador; falta recorrer manualmente la lista de la Fase 3 en `docs/TESTING.md` (editor táctil, guardado en IndexedDB, recarga, vista previa y transiciones entre mapas).

## Sesión 10 — Interfaz tipo Unity planificada para la Fase 4 (2026-12-16)
- Motivo: el usuario preguntó si la interfaz actual es la definitiva y expresó que pensaba en una interfaz estilo Unity.
- **Decisión D-016 (CONFIRMADA):** la interfaz de pestañas actual no es la final; el rediseño tipo Unity se adopta al iniciar la **Fase 4**, no en la Fase 3. Escritorio/tablet con paneles acoplados (Jerarquía, Viewport, Inspector, Recursos/Consola) y móvil con cajones/pestañas desplegables; sin librerías de UI/docking nuevas; el estado del layout es preferencia de UI (`localStorage`).
- **Documentación actualizada:** `docs/DECISIONS.md` (D-016), `docs/ROADMAP.md` (nueva tarea en Fase 4), `docs/ARCHITECTURE.md` (sección 16) y este registro.
- **Código:** sin cambios; la Fase 3 sigue tal cual y pendiente de verificación manual en móvil.

## Sesión 11 — Fase 4: espacio de trabajo tipo Unity (2026-12-16)
- Motivo: el usuario dio el visto bueno a la Fase 3 («muy bien») y pidió avanzar («dale») con el rediseño de interfaz tipo Unity al inicio de la Fase 4 (D-016). Se registra la aceptación del usuario sobre la Fase 3 y se inicia la Fase 4.
- **Shell (`src/app/StudioApp.ts`):** `APP_TEMPLATE` reorganizado en topbar + `.workspace` con paneles **Jerarquía** (árbol de mapas; al tocar uno se abre en el editor mediante `MapEditorView.selectMapById`), **Viewport** (Jugar/Mapa/Biblioteca), **Inspector** (contexto del mapa activo, estado del juego o ajustes de biblioteca) y **Recursos y consola** (recursos del proyecto con estado OK/Falta y registro de mensajes con hora/tono). En móvil (<1024 px) barra de botones Jerarquía/Inspector/Consola y cajones fijos con fondo atenuado; cierre con ✕, fondo, Escape, cambio de vista o al agrandar a escritorio. Registro conectado a toasts, mensajes, guardado de proyecto, ajustes de biblioteca, importación/eliminación de recursos y partida.
- **Editor (`src/app/MapEditorView.ts`):** nueva opción `onStateChange`, método público `getContext()` (resumen del mapa/capa/entidades/validación) y `selectMapById()`. Sin cambios en las operaciones puras.
- **Biblioteca (`src/app/LibraryView.ts`):** opción `onLibraryChange` opcional para avisar de importaciones y eliminaciones.
- **Estilos (`src/app/styles.css`):** sección «Fase 4 — Espacio de trabajo tipo Unity»: grid de 3 columnas + consola inferior en escritorio ≥1024 px, cajones desplegables y botones en móvil, estilos de árbol, inspector, pestañas de consola, log y recursos.
- **Documentación:** `docs/ROADMAP.md` (Fase 3 aceptada; Fase 4 EN PROGRESO con el primer ítem completado), `docs/ARCHITECTURE.md` (sección 16 actualizada a base implementada), `docs/TESTING.md` (lista de verificación manual del espacio de trabajo), `README.md`.
- **Pruebas:** `npm run typecheck` sin errores; `npm test` 12 archivos / 139 pruebas en verde; `npm run build` correcto; servidor Vite de desarrollo responde 200.
- **Ajuste tras prueba del usuario (2026-12-16):** el usuario indicó que en el móvil (incluso en horizontal) seguía viendo la interfaz anterior. Causa: el layout acoplado solo se activaba a ≥1024 px y el móvil en horizontal se quedaba por debajo, mostrando solo los botones discretos de cajones. Se bajó el umbral: `600–1023 px` usa layout compacto de 3 columnas + consola inferior (barra superior reducida), `<600 px` usa un dock inferior fijo visible con Jerarquía/Inspector/Consola y cajones; `≥1024 px` mantiene el layout amplio. Actualizados `styles.css`, `StudioApp.ts` (cierre de cajón al superar 600 px), `ARCHITECTURE.md`, `TESTING.md`, `README.md`. `npm run typecheck` sin errores; `npm run build` correcto; servidor Vite 200.
- **Adaptación a móvil horizontal (2026-12-16):** a petición del usuario se afinó el layout compacto (600–1023 px): paneles laterales con anchos fluidos (`clamp`), consola inferior más baja y reducida aún más en pantallas de poca altura (≤480 px), marca oculta en la barra superior y botones Jerarquía/Inspector/Consola para plegar/desplegar paneles acoplados y ganar espacio para el Viewport. En Jugar, el marco del juego y la cruceta se colocan en dos columnas y se oculta la ayuda larga; el lienzo del editor limita su alto a 42vh. Archivos: `src/app/StudioApp.ts` (estado `hiddenPanels` y toggles), `src/app/styles.css` (bloque compacto y ajuste por altura). `npm run typecheck` sin errores; `npm test` 12 archivos / 139 pruebas en verde; `npm run build` correcto; servidor Vite 200.
- **Verificación manual pendiente:** comprobar en móvil vertical, móvil horizontal (600–1023 px) y pantalla ancha los paneles, cajones, plegado de paneles, navegación desde Jerarquía y actualización del Inspector/Consola (lista en `docs/TESTING.md`).

## Sesión 12 — Fase 4: editor de pixel art (2026-12-17)
- Motivo: el usuario pidió continuar con el editor de pixel art para cumplir la aceptación de la Fase 4 («crear o modificar un recurso, guardarlo en la biblioteca y usarlo en el juego»), manteniendo el espacio de trabajo tipo Unity y sin dependencias nuevas.
- **Núcleo puro (`src/editor/`):** `pixelOps.ts` (buffer RGBA y operaciones puras: pincel 1–4 px, borrador, línea Bresenham, rectángulo de contorno, relleno por 4 vecinos, simetría X/Y, cuentagotas, paleta por frecuencia, hex/CSS) y `pngCodec.ts` (PNG RGBA 8 bits con IHDR/IDAT/IEND, filtro 0, bloques deflate almacenados, CRC32 y Adler32 propios, determinista). Límite de lienzo del editor: 512 px por lado.
- **Biblioteca:** `LibraryService.updateImported` conserva ID y fecha de importación, revalida PNG y metadatos, ignora el propio recurso en la comprobación de duplicados, sustituye el registro con nuevo Blob/miniatura/SHA-256 y revoca la blob URL anterior; `releasePreviewUrl` y `findDuplicate(sha, ignoreId)` extraídos. `slotShapeIncompatibility` añadido a `overrides.ts` (reutilizado por `slotIncompatibility`).
- **Editor visual (`src/app/PixelEditorView.ts`):** canvas 2D con herramientas lápiz, borrador, relleno, cuentagotas, línea, rectángulo y mover; pincel 1–4, paleta de 16 colores + colores del lienzo + selector, cuadrícula, zoom 1–24× con límite por tamaño, simetría ↔/↕, deshacer/rehacer (50 pasos), indicador de cambios sin guardar, confirmación al descartar, lienzos nuevos tileset 64×32 y spritesheet 48×64, apertura de PNG de la biblioteca (incluidos como copia; importados editables), formulario de metadatos y guardado como recurso nuevo/actualización con miniatura 128×128.
- **Integración (`StudioApp.ts`, `LibraryView.ts`, `styles.css`):** pestaña **Pixel** y sección `pixel-view`; botón «Abrir en editor de pixel art» en el detalle de recursos PNG; `LibraryView.refresh()` tras guardar; Inspector con contexto del lienzo; Consola con avisos; bloqueo de guardado si un recurso en uso quedaría incompatible con su ranura (`slotShapeIncompatibility`); reinicio de Phaser conservando el snapshot cuando se actualiza un recurso en uso; estilos `.px-*` táctiles y ajuste de pestañas desplazables en móvil. El historial y el lienzo actual no se persisten.
- **Pruebas:** nuevo `tests/unit/pixelEditor.test.ts` (buffer, simetría, pincel, líneas, rectángulos, relleno, paleta, colores, PNG válido como tileset/spritesheet, CRC conocido, bloques > 65535 bytes, límite 512×512); ampliado `tests/unit/libraryImport.test.ts` (actualización de importados, conservación de ID/fecha, duplicados ignorando el propio ID, errores sin tocar el almacén, revocación de URL) y `tests/unit/projectOverrides.test.ts` (`slotShapeIncompatibility`).
- **Documentación:** nueva decisión D-017 en `docs/DECISIONS.md`; `docs/ARCHITECTURE.md` (estructura Fases 1–4 y sección 17), `docs/ROADMAP.md` (Fase 4 con editor de pixel art base y alcance pendiente), `docs/TESTING.md` (lista de verificación manual del editor), `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 13 archivos / 158 pruebas en verde; `npm run build` correcto; servidor Vite de desarrollo responde 200.
- **Verificación manual pendiente en móvil:** recorrer la lista del editor de pixel art en `docs/TESTING.md` (dibujo táctil, guardado/actualización en IndexedDB, uso en el juego, bloqueo por incompatibilidad y reinicio del juego). No se ha podido automatizar el navegador en Termux.
- **Alcance no incluido en esta iteración:** selección, capas, tamaños personalizados en la UI, importación de archivo dentro del editor y exportación a archivo; editores de sprites, animaciones, tilesets y audio.

## Sesión 13 — Fase 4: guardar cambios sobre el mismo recurso (2026-12-17)
- **Motivo:** tras probar el editor, el usuario indicó que al modificar una imagen y guardarla se generaba otro recurso en lugar de guardar los cambios en la misma imagen.
- **Modelo y catálogo:** `LibraryItem.modified?: boolean` para marcar un incluido con versión guardada por el usuario; `toBuiltinOverrideItem` en `catalog.ts` construye el elemento superpuesto conservando `origin: 'builtin'`, su posición y permitiendo restaurar.
- **Servicio de biblioteca:** los registros de IndexedDB cuyo ID coincide con un incluido se cargan como superposiciones (`builtinOverrides`) y no como importados; `items` sustituye el incluido por su versión modificada. Nuevos `updateBuiltin(id, request)` (mismo ID, revalidación PNG/metadatos, duplicados ignorando el propio ID, blob/miniatura/SHA nuevos, revocación de URL anterior) y `restoreBuiltin(id)` (borra la superposición y devuelve el original). Lógica común de validación/registro extraída a `buildUpdatedRecord`; `findDuplicate` tiene en cuenta importados, superposiciones e incluidos y acepta `{ importedId, builtinId }` para ignorar el propio recurso.
- **Editor de pixel art:** abrir un incluido ya no crea copia ni cambia el nombre; guarda con `updateBuiltin` y conserva ID/nombre. El editor pasa a editar el recurso guardado; textos de modo/aviso adaptados a importado, incluido o lienzo nuevo. Se eliminó el campo `preset` que quedó sin uso.
- **Biblioteca y shell:** insignia «Incluido · modificado» y botón «Restaurar versión original» con confirmación en el detalle; `onResourceReverted` reinicia Phaser conservando el snapshot si el recurso está en uso. `pixelSaveBlockReason` usa `slotResourceId(this.project, slot)` para proteger también los recursos usados por defecto (no solo los ajustes explícitos). Inspector muestra el modo «Recurso incluido (se guarda tu versión)».
- **Pruebas:** dos pruebas nuevas en `tests/unit/libraryImport.test.ts` para `updateBuiltin`/`restoreBuiltin` (persistencia de la superposición al recargar, restauración, rechazo de desconocidos, duplicados con importados y sin cambios). Total 13 archivos / 160 pruebas.
- **Documentación:** nueva decisión D-018 en `docs/DECISIONS.md` (y ajustes puntuales en D-017), `docs/ARCHITECTURE.md` sección 17, `docs/ROADMAP.md`, `docs/TESTING.md`, `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 13 archivos / 160 pruebas en verde; `npm run build` correcto; servidor Vite 200.
- **Verificación manual pendiente en móvil:** editar un incluido y guardar (sin que aparezca otro recurso), recargar y comprobar persistencia, usar la versión modificada en el juego y restaurar el original.

## Sesión 14 — Fase 4: selección, capas e importación/exportación PNG (2026-12-17)
- **Motivo:** tras validar el usuario el guardado sobre el mismo recurso («perfecto funciona»), se pidió el siguiente paso; se completan las funciones pendientes de la especificación 7.1 del editor de pixel art (selección, capas, importación y exportación PNG).
- **Documento con capas (`src/editor/pixelDocument.ts`):** `PixelDocument` con hasta 8 capas (`id`, `name`, `visible`, `data`), capa activa, composición alfa source-over de capas visibles, operaciones puras para añadir/duplicar/reordenar/ocultar/eliminar/seleccionar capas e instantáneas completas con tamaño en bytes para acotar el historial.
- **Selección y portapapeles (`src/editor/pixelOps.ts`):** `PixelRect`, `normalizeCellRect`, `clampRect`, `rectContains`, `cropBuffer`, `blitBuffer` (recorte a límites y opción de ignorar transparencia), `clearRect`.
- **Vista (`src/app/PixelEditorView.ts`):** pasa de un buffer único a un documento con capas; todas las herramientas dibujan en la capa activa y el cuentagotas lee la composición; historial de 50 pasos acotado a 24 MB con instantáneas del documento; herramienta Selección con rectángulo por arrastre y movimiento de píxeles arrastrando dentro (previsualización y una sola entrada de deshacer); barra Copiar/Cortar/Pegar/Borrar/Deseleccionar con portapapeles interno; panel de capas (añadir, duplicar, subir/bajar, ojo de visibilidad, eliminar); botones Importar PNG (archivo local validado con `inspectResourceFile` y límite 512 px, como borrador nuevo) y Exportar PNG (descarga de la composición visible); `PixelEditorContext` amplía capas y selección.
- **Shell y estilos (`StudioApp.ts`, `styles.css`):** el Inspector muestra capa activa/total y selección; estilos táctiles para la barra de selección, panel de capas, filas de capa y cursor de selección.
- **Pruebas:** nuevas pruebas en `tests/unit/pixelEditor.test.ts` para rectángulos, copiar/pegar/borrar, composición de capas con alfa, alta/duplicado/reorden/eliminación/límite de capas y restauración de instantáneas. Total 13 archivos / 166 pruebas.
- **Documentación:** nueva decisión D-019 en `docs/DECISIONS.md`; `docs/ARCHITECTURE.md` (estructura y flujo del editor), `docs/ROADMAP.md`, `docs/TESTING.md` (nuevos pasos manuales), `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 13 archivos / 166 pruebas en verde; `npm run build` correcto; servidor Vite 200.
- **Riesgos y pendientes:** verificación manual táctil en móvil de selección, capas, importación de archivo y descarga PNG; las capas se aplanan al guardar/exportar y no se persisten; sin tamaños personalizados en la UI, transformar/voltear selección ni opacidad por capa.

## Sesión 15 — Fase 4: editor de sprites 48×64 (2026-12-17)
- **Motivo:** el usuario validó el editor de pixel art y pidió avanzar al editor de sprites (especificación 7.2): abrir un spritesheet 48×64 de la biblioteca, mostrar la cuadrícula de fotogramas de 16×16, editar cada fotograma, previsualizar la animación y guardar los cambios en el mismo recurso.
- **Decisión y lógica pura:** nueva D-020 en `docs/DECISIONS.md`. Nuevo `src/editor/spriteOps.ts`: constantes de la hoja de personaje 48×64 (3×4 fotogramas de 16×16; filas abajo/izquierda/derecha/arriba), `isCharacterSheetSize`, `frameRect`, `frameAtCell`, `directionForFrame`, `frameColumnForIndex`, `frameIndexFor`, `frameLabel`, `extractFrame`, `writeFrame`, `clearFrame`, `copyFrame`, `flipFrameHorizontal`, `flipFrameVertical`, `walkSequenceForDirection`, `frameAtStep`, `frameOpaquePixels` y `frameColorAt`. `floodFill` de `src/editor/pixelOps.ts` acepta un rectángulo de límites opcional.
- **Vista (`src/app/PixelEditorView.ts`):** nueva opción `mode: 'pixel' | 'sprite'`; en modo sprite arranca con un spritesheet nuevo 48×64, filtra el selector e importación a PNG 48×64, fija la categoría en Personajes y reutiliza herramientas, capas, selección, historial, PNG y guardado. En el lienzo se dibuja la rejilla de fotogramas, se atenúa el resto y se resalta el activo; tocar otro fotograma con las herramientas de dibujo lo selecciona y los trazos/figuras/relleno/simetría quedan confinados al fotograma activo (extraer, dibujar y reescribir). Panel «Fotogramas» con 12 botones (miniatura y número) agrupados por dirección, etiqueta del activo y acciones con deshacer (voltear ↔/↕, copiar, pegar, vaciar). Vista previa 96×96 de la animación de caminar por dirección a ≈160 ms con Reproducir/Pausar; se detiene al salir de la pestaña. `PixelEditorContext` amplía `mode`, `activeFrame` y `previewDirection`.
- **Shell, biblioteca y estilos (`StudioApp.ts`, `LibraryView.ts`, `styles.css`):** nueva pestaña **Sprite** con sección `sprite-view` y segunda instancia de `PixelEditorView`; el detalle de Biblioteca muestra «Abrir en editor de sprites» para PNG 48×64 (mantiene «Abrir en editor de pixel art»); Inspector con filas de fotograma activo y vista previa; estilos `.px-sprite-panel`, `.px-frame-*`, `.px-preview-*` y `.lib-edit-actions`.
- **Pruebas:** nuevo `tests/unit/spriteOps.test.ts` (7 pruebas: cuadrícula 3×4, mapeo de filas/columnas/etiquetas/rectángulos, localización por casilla, extracción/escritura, vaciado/copia/volteo, secuencia de caminar y relleno confinado a límites). Total 14 archivos / 173 pruebas.
- **Documentación:** D-020 en `docs/DECISIONS.md`; `docs/ARCHITECTURE.md` (estructura y sección 18), `docs/ROADMAP.md` (7.2 base completada con pendientes), `docs/TESTING.md` (verificación manual del editor de sprites), `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 14 archivos / 173 pruebas en verde; `npm run build` correcto; servidor Vite 200.
- **Alcance no incluido / pendientes:** corte de hojas de otros tamaños y rejilla configurable, cambio de dimensiones/número de fotogramas, reordenar/insertar fotogramas, umbral de transparencia, línea de tiempo y onion skin (7.2/7.3). Verificación manual táctil en el móvil pendiente (lista en `docs/TESTING.md`).

## Sesión 16 — Fase 4: editor de sprites con rejilla configurable (2026-12-17)
- **Motivo:** el usuario probó el editor de sprites e indicó que los spritesheets que importa desde la galería del móvil no miden 48×64 y el editor no le dejaba importarlos/abrirlos para editarlos.
- **Decisión (D-021):** cualquier PNG de hasta 512 px por lado se puede abrir en el editor de sprites con una rejilla `SpriteGrid` configurable (ancho/alto de fotograma, máximo 128 fotogramas); la hoja 48×64 conserva su rejilla 3×4 y la animación de caminar. La rejilla no se persiste como metadato (se sugiere al abrir y se puede ajustar).
- **Lógica pura (`src/editor/spriteOps.ts`):** generalizadas las operaciones de fotogramas sobre `SpriteGrid` (`gridForSize`, `gridProblem`, `suggestFrameSize`/`suggestGridForSize`, `frameRectInGrid`, `frameAtCellInGrid`, `frameLabelInGrid`, `extractFrameInGrid`, `writeFrameInGrid`, `clearFrameInGrid`, `copyFrameInGrid`, `flipFrameHorizontalInGrid`, `flipFrameVerticalInGrid`, `rowFrameIndices`, `frameOpaquePixelsInGrid`, `isCharacterGrid`, `sheetMatchesGrid`, `gridLabel`) y conservadas las funciones 48×64 (D-020) delegando en las genéricas.
- **Vista (`src/app/PixelEditorView.ts`):** en modo sprite cualquier PNG de la biblioteca o archivo local ≤512 px se abre; rejilla inicial 16×16 para 48×64, sugerida (tamaños habituales o divisor común) o la hoja entera como un fotograma. Panel «Fotogramas» con campos «Ancho»/«Alto» y botón «Aplicar rejilla» (valida, no toca píxeles, recoloca el fotograma activo y reinicia la vista previa); lista de fotogramas agrupada por dirección en 48×64 o cuadrícula desplazable «Fotograma N» en otras hojas; rejilla del lienzo, atenuación, selección por toque y confinamiento de trazos/figuras/relleno/simetría basados en la rejilla activa; portapapeles de fotogramas solo si coincide el tamaño; vista previa de caminar por dirección en 48×64 o de la fila activa (en pausa el fotograma activo) en otras hojas, escalada manteniendo proporción; `PixelEditorContext` añade `frameGrid` y `previewDirection` pasa a ser dirección o «Fila N».
- **Shell, biblioteca y estilos (`StudioApp.ts`, `LibraryView.ts`, `styles.css`):** «Abrir en editor de sprites» visible para cualquier PNG; Inspector con fila «Rejilla» y pista actualizada; estilos `.px-grid-*`, `.px-grid-info` y `.px-frame-grid.is-generic` (cuadrícula desplazable), miniaturas con `object-fit: contain`.
- **Pruebas:** 4 pruebas nuevas en `tests/unit/spriteOps.test.ts` (11 en total en ese archivo): validación de rejillas y mensajes, sugerencia de rejilla en hojas habituales y difíciles (300×200, 30×40, 509×503, 512×512), operaciones de fotogramas en rejilla 4×2 de 32×32 y `rowFrameIndices`. Total 14 archivos / 177 pruebas.
- **Documentación:** D-021 en `docs/DECISIONS.md`; `docs/ARCHITECTURE.md` (estructura y sección 18), `docs/ROADMAP.md`, `docs/TESTING.md` (verificación manual de hojas de otros tamaños), `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 14 archivos / 177 pruebas en verde; `npm run build` correcto; servidor Vite 200.
- **Pendientes:** verificación manual en el móvil con spritesheets reales de la galería; hojas de más de 512 px, cambio de dimensiones/número de fotogramas, reordenar/insertar fotogramas, umbral de transparencia y persistir la rejilla por recurso.

## Sesión 17 — Fase 4: editor de tilesets con rejilla configurable (2026-12-17)
- **Motivo:** tras cerrar el editor de sprites con rejilla configurable (sesión 16), se avanzó a la siguiente tarea de la Fase 4: el editor de tilesets (especificación 7.4).
- **Decisión (D-022):** se reutiliza `PixelEditorView` con un tercer modo `tileset` y las mismas operaciones puras de rejilla de `spriteOps.ts`, con etiqueta en tiles (`gridLabelWithUnit`). La rejilla de tiles es configurable (16×16 por defecto; 8 tiles en 64×32) y no se persiste; el guardado actualiza el mismo recurso PNG (D-018). Quedan pendientes agrupar tiles, autotiles, bordes/esquinas, terrenos, variantes y escena de prueba; las colisiones por tile ya se editan en el editor de mapas.
- **Lógica pura (`src/editor/spriteOps.ts`):** añadida `gridLabelWithUnit(grid, 'fotogramas' | 'tiles')` (usada por `gridLabel`); las operaciones de rejilla ya existentes de D-021 se aplican a tiles sin duplicarlas.
- **Vista (`src/app/PixelEditorView.ts`):** `PixelEditorMode = 'pixel' | 'sprite' | 'tileset'`. En modo tileset arranca con un tileset nuevo 64×32, selector «Tileset» con todos los PNG de la biblioteca, importación de cualquier PNG ≤512 px como borrador y categoría fijada en Tilesets. El panel de tiles usa la lista genérica «Tile N», campos «Ancho»/«Alto» y «Aplicar rejilla» con validación `gridProblem`; la edición (trazos, figuras, relleno, simetría) queda confinada al tile activo y las acciones voltear ↔/↕, copiar, pegar (con comprobación de tamaño) y vaciar actúan sobre él con deshacer. La vista previa de 96×96 repite el tile activo en mosaico con un patrón `repeat` y se ocultan los controles de dirección y reproducción. Los mensajes usan «Tile N».
- **Shell, biblioteca y estilos (`StudioApp.ts`, `LibraryView.ts`):** nueva pestaña **Tileset** con sección `tileset-view` y tercera instancia de `PixelEditorView`; «Abrir en editor de tilesets» en el detalle de cualquier PNG; Inspector con «Tile activo», «Rejilla» y modo «Editor de tilesets».
- **Pruebas:** ampliada la prueba existente de `gridLabel` en `tests/unit/spriteOps.test.ts` para `gridLabelWithUnit(grid, 'tiles')`. Total 14 archivos / 177 pruebas.
- **Documentación:** D-022 en `docs/DECISIONS.md`; `docs/ARCHITECTURE.md` (sección 19), `docs/ROADMAP.md` (7.4 base completada con pendientes), `docs/TESTING.md` (verificación manual del editor de tilesets), `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 14 archivos / 177 pruebas en verde; `npm run build` correcto; servidor Vite 200.
- **Pendientes:** verificación manual táctil en el móvil; agrupar tiles, autotiles, bordes y esquinas, terrenos, variantes, escena de prueba con varios tiles y persistir rejilla/metadatos.

## Sesión 18 — Fase 4: deshacer/rehacer en el editor de mapas (2026-12-17)
- **Motivo:** completar «Deshacer/rehacer donde corresponda» de la Fase 4; el editor de mapas era el único editor sin historial.
- **Decisión (D-023):** pilas de instantáneas inmutables del borrador en `MapEditorView` (máx. 40), una entrada por trazo de pintura/borrado y una por operación confirmada; botones «↶ Deshacer»/«↷ Rehacer» en el encabezado.
- **Archivos:** `src/app/MapEditorView.ts` (`undoStack`, `redoStack`, `strokeStartDraft`, `pushUndo`, `undo`, `redo`, `adoptHistoryProject`; `commitCandidate` y `endCanvasPointer` apilan; «Descartar» limpia el historial; el aviso de borrar mapa menciona Deshacer), `docs/DECISIONS.md` (D-023), `docs/ROADMAP.md`, este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 14 archivos / 177 pruebas en verde; `npm run build` correcto; servidor Vite 200.
- **Pendientes:** verificación manual en el móvil de deshacer/rehacer en mapa (pintar, pegar, redimensionar, borrar mapa y descartar).

## Sesión 19 — Fase 4: editor de animaciones (2026-12-17)
- **Motivo:** continuar la Fase 4 con la especificación 7.3: línea de tiempo, fotogramas, onion skin, velocidad, repetición, vista previa, animaciones en cuatro direcciones y exportación de spritesheets con metadatos.
- **Decisión (D-024):** las animaciones se editan sobre el borrador del proyecto (`project.animations`, formato v2 sin cambios) y se guardan/deshacen con el editor de mapas; la rejilla de la hoja es de sesión y la exportación genera una tira PNG horizontal y un JSON de metadatos.
- **Lógica pura (`src/editor/animationOps.ts`):** `animationProblem`, `createAnimation`, `updateAnimation`, `removeAnimation`, `duplicateAnimation`, `uniqueAnimationKey`, `animationDurationMs`, `addAnimationFrame`, `removeAnimationFrame`, `moveAnimationFrame`, `setAnimationFrameAt`, `replaceAnimation`, `animationKeyPrefix`, `createWalkDirectionAnimations`, `directionSiblingsForAnimation`, `composeAnimationStrip` y `animationMetadata`. Nuevas 9 pruebas en `tests/unit/animationOps.test.ts`.
- **Borrador (`src/app/MapEditorView.ts`):** métodos públicos `getDraftProject`, `applyAnimations` (declara en `resources` los spritesheets nuevos), `applyPlayerWalkAnimations` y `reloadBaseProject`; todos pasan por `commitCandidate` e historial D-023.
- **Vista (`src/app/AnimationEditorView.ts`):** lista de animaciones, formulario (clave, spritesheet, rejilla ajustable, velocidad, bucle/repeticiones), línea de tiempo con miniaturas y mover/quitar, selector de fotogramas de la hoja para añadir/reemplazar, vista previa 128×128 con reproducción y onion skin, «Crear 4 direcciones», «Usar como caminar del protagonista», bloqueo al eliminar animaciones del protagonista y exportación PNG/JSON.
- **Shell y estilos (`src/app/StudioApp.ts`, `src/app/styles.css`):** nueva pestaña **Animación** (`animation-view`), Inspector con contexto de animación, sincronización con el borrador al cambiar el mapa; estilos `.an-*`.
- **Documentación:** D-024, `docs/ARCHITECTURE.md` (sección 20), `docs/ROADMAP.md`, `docs/TESTING.md`, `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 15 archivos / 186 pruebas en verde; `npm run build` correcto; servidor Vite 200.
- **Pendientes:** verificación manual en el móvil; importar animaciones desde JSON, umbral de transparencia y persistir rejilla/metadatos por recurso.

## Sesión 20 — Fase 4: editor de audio y música por mapa (2026-12-17)
- **Motivo:** continuar la Fase 4 con la especificación 7.5: elegir/importar audio, reproducir con volumen, forma de onda, recorte y música por escena.
- **Decisión (D-025):** el recorte se guarda como recurso WAV nuevo (no sustituye al original); la reproducción y decodificación usan Web Audio; se añade `ProjectMap.musicResourceId` opcional (compatible hacia atrás, sin cambiar `formatVersion`) para música propia por mapa.
- **Lógica pura (`src/editor/audioOps.ts`):** `encodeWavPcm16`, `trimAudioSamples`, `scaleAudioSamples`, `peakEnvelope`, `audioDurationSeconds`, `pcm16WavDurationSeconds` e `isFullSelection`. Nuevas 6 pruebas en `tests/unit/audioOps.test.ts`; 2 pruebas nuevas de música de mapa en `tests/unit/project.test.ts`.
- **Vista (`src/app/AudioEditorView.ts`):** pestaña **Audio** con selector de audios, importación local validada, forma de onda con selección y cabezal, deslizadores de inicio/fin, volumen 0–200 %, reproducción de la selección (Web Audio), restablecer, guardar recorte como WAV nuevo (≤120 s y ≤24 MB), y panel de música del mapa abierto (aplicar/quitar). El Inspector muestra pista, duración, selección, volumen, reproducción, mapa y música.
- **Borrador y motor:** `MapEditorView.getCurrentMapInfo()` y `applyMapMusic(...)` (con historial D-023 y alta en `resources`); `ProjectMap.musicResourceId?` y validación en `src/projects/validate.ts`; `RpgScene` usa la música del mapa o la global y la sincroniza al viajar (`travelThrough`, `desiredMusicId`, `syncMusic`, `stopMusic`).
- **Shell y estilos (`src/app/StudioApp.ts`, `src/app/styles.css`):** nueva pestaña **Audio** (`audio-view`), rama del Inspector, importación de audio vía `LibraryService.importResource` con refresco de la Biblioteca, estilos `.au-*`.
- **Documentación:** D-025, `docs/ARCHITECTURE.md` (sección 21), `docs/ROADMAP.md`, `docs/TESTING.md`, `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 16 archivos / 194 pruebas en verde; `npm run build` correcto; servidor Vite 200.
- **Pendientes:** verificación manual en el móvil; fundidos, normalización, edición multipaso, volumen de música editable y persistir recortes como ajuste del recurso.

## Sesión 21 — Fase 4: exportar/importar proyecto portable (2026-12-17)
- **Motivo:** completar la especificación 7.6 de la Fase 4 con un paquete portable que incluya proyecto, ajustes y recursos importados/modificados.
- **Decisión (D-026):** un único JSON `pokemon-rpg-studio-project-bundle` v1 con recursos en base64 (sin ZIP ni dependencias), exportando solo los recursos necesarios para el borrador y los ajustes; al importar se conservan los IDs, se valida todo el contenido como no confiable y se verifica el SHA-256 real de cada archivo antes de guardarlo.
- **Lógica pura (`src/library/projectBundle.ts`):** `encodeBase64`/`decodeBase64`, `createProjectBundle`, `serializeProjectBundle`, `parseProjectBundle` (formato, versión, tipos, tamaños, base64, `inspectResourceFile`, coherencia formato/categoría, dimensiones, miniatura, IDs, recursos incluidos, ajustes con `slotShapeIncompatibility` y `validateProject`); límites de 256 recursos, 64 MB totales, 2 MB por PNG y 24 MB por audio.
- **Biblioteca (`src/library/libraryService.ts`):** `exportBundleResources()` (registros guardados con bytes) y `restoreBundleResources()` (verifica SHA-256, guarda conservando IDs y recarga con `init()`). `src/projects/resources.ts` incluye ahora `map.musicResourceId`.
- **Aplicación e interfaz (`src/app/LibraryView.ts`, `src/app/StudioApp.ts`, `src/app/styles.css`):** barra «Proyecto portable» en la lista de la Biblioteca con «Exportar proyecto» e «Importar proyecto…»; `StudioApp.exportProjectBundle` (borrador actual + ajustes + recursos necesarios, descarga `proyecto-<slug>.json`) e `importProjectBundleFile` (límite 100 MB, lectura JSON, validación, restauración de recursos, `setOverride`, guardado del proyecto, `reloadBaseProject`, sincronización de animación/audio, refresco de Biblioteca y reinicio del juego); estilos `.lib-project-bar`/`.lib-project-label`.
- **Pruebas:** nuevo `tests/unit/projectBundle.test.ts` con 11 pruebas (base64, ida y vuelta, recursos importados/modificados, rechazos de contenido manipulado, ajustes, proyecto inválido y restauración/exportación con `LibraryService`).
- **Documentación:** D-026, `docs/ARCHITECTURE.md` (sección 22), `docs/ROADMAP.md` (Fase 4 marcada como implementada con verificación manual pendiente), `docs/TESTING.md` (sección + lista consolidada), `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 17 archivos / 205 pruebas en verde; `npm run build` correcto; servidor Vite 200.
- **Pendientes:** verificación manual en el móvil de toda la Fase 4 (lista consolidada en `docs/TESTING.md`); extras opcionales (exportar recursos no usados/favoritos, ZIP, vista previa previa a importar).

## Sesión 22 — Fase 5: modelo de criaturas y editor de criaturas (2026-12-17)
- **Motivo:** iniciar la Fase 5 por el modelo de datos y su editor (D-027), antes de implementar el bucle jugable.
- **Decisión (D-027):** proyecto en formato v3 con `creatureTypes`, `moves`, `creatures`, `items`, `shops`, `quests`, `economy` y `ProjectMap.encounters?`; validación completa, migración v1/v2 → v3 y proyecto de ejemplo con datos originales (tipos normal/fuego/agua/planta, 8 movimientos, 4 criaturas originales con evolución Brote → Frondoso, objetos, tienda, misión «Primer equipo» y encuentros en la pradera).
- **Lógica pura (`src/editor/creatureOps.ts`):** normalización/unicidad de IDs, usos, criatura vacía, guardar/eliminar/duplicar con validación del proyecto y recursos conocidos. Nuevas 8 pruebas en `tests/unit/creatureOps.test.ts`; ampliadas las pruebas de proyecto y migración.
- **Vista (`src/app/CreatureEditorView.ts`):** pestaña **Criaturas** con lista, alta/duplicado/eliminación, ID inmutable, tipos (1–2), estadísticas, captura, experiencia base, crecimiento, rareza, hábitat, learnset/evoluciones editables por filas, crianza, sprite/sonido opcionales, vista previa y guardado en el borrador.
- **Shell y estilos (`src/app/StudioApp.ts`, `src/app/styles.css`):** pestaña **Criaturas**, sección `creatures-view`, sincronización con el borrador, rama del Inspector y estilos `.cr-*`.
- **Documentación:** D-027, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/TESTING.md`, `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 18 archivos / 221 pruebas en verde; `npm run build` correcto.
- **Pendientes:** verificación manual en el móvil del editor de criaturas.

## Sesión 23 — Fase 5: bucle RPG jugable, guardado v2 y tienda en NPC (2026-12-17)
- **Motivo:** hacer jugable el modelo RPG editable: encuentros, captura, inventario, misiones, experiencia/evolución, crianza, economía/tiendas y su persistencia.
- **Decisión (D-028):** lógica pura en `src/rpg/` (`creatureLogic.ts`, `inventory.ts`, `quests.ts`, `breeding.ts`, `gameState.ts`), estado RPG conservado por `RpgScene` con eventos `rpg:state`, `rpg:encounter` y `rpg:shop`, acciones en `RpgGameHandle`, interfaz HUD/encuentro/paneles/tienda en `StudioApp`, guardado v2 validado que migra v1 con estado RPG vacío, y `MapNpc.shopId?` validado para que un NPC abra una tienda (Tendera Marta en el ejemplo).
- **Lógica y pruebas:** nuevas pruebas en `tests/unit/creatureLogic.test.ts` (13), `tests/unit/rpgSystems.test.ts` (20: inventario/economía, misiones, estado RPG, captura, visitas, experiencia, crianza y tiendas) y `tests/unit/save.test.ts` (14, con v1 → v2 y rechazo de estados corruptos). `src/projects/validate.ts` migra v2 descartando `shopId` desconocidos.
- **Motor (`src/engine/scenes/RpgScene.ts`, `events.ts`, `rpgGame.ts`):** estado inicial con la primera criatura a nivel 5 y mochila inicial, visitas de mapa, charla con misiones, apertura de tienda, encuentro al pisar hierba (20 %), captura/huida, uso de objetos, cambio de activo, cría y eclosión por píxeles caminados, pausa del jugador con encuentro/modal.
- **Interfaz (`src/app/StudioApp.ts`, `src/app/styles.css`):** barra RPG sobre los controles táctiles, superposiciones de encuentro, panel Equipo/Mochila/Misiones/Crianza y tienda, avisos y registro; estilos `.rpg-*`.
- **Documentación:** D-028, `docs/ARCHITECTURE.md` (sección 23), `docs/ROADMAP.md`, `docs/TESTING.md`, `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 20 archivos / 256 pruebas en verde; `npm run build` correcto.
- **Pendientes:** combate completo (Fase 6), verificación manual del bucle en el móvil.

## Sesión 24 — Fase 5: pestaña Datos RPG y tienda en el formulario de NPC (2026-12-17)
- **Motivo:** completar «datos editables» del bucle RPG permitiendo editar desde la interfaz tipos, movimientos, objetos, tiendas, misiones, economía y encuentros, y asignar tienda a un NPC.
- **Decisión (D-029):** pestaña **Datos RPG** con siete sub-secciones sobre el borrador del editor de mapas y operaciones puras en `src/editor/rpgOps.ts`; selector «Tienda que abre al hablar» en el formulario de NPC con validación en `addNpcToMap`/`updateNpcInMap`.
- **Lógica y pruebas:** `tests/unit/rpgOps.test.ts` (9 pruebas: IDs, tipos, movimientos, objetos, tiendas, misiones, economía y encuentros) y pruebas nuevas de `shopId` en `tests/unit/mapOps.test.ts` y `tests/unit/project.test.ts` (validación y migración v2).
- **Vista y shell (`src/app/RpgDataEditorView.ts`, `src/app/MapEditorView.ts`, `src/app/StudioApp.ts`, `src/app/styles.css`):** editor con listas, formularios, confirmaciones y guardas de uso; pestaña **Datos RPG**, sincronización con el borrador, rama del Inspector y estilos `.rd-*`.
- **Documentación:** D-029, `docs/ARCHITECTURE.md` (sección 24), `docs/ROADMAP.md` (Fase 5 implementada con verificación manual pendiente), `docs/TESTING.md`, `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 21 archivos / 266 pruebas en verde; `npm run build` correcto; servidor Vite 200.
- **Pendientes:** verificación manual de la Fase 5 en el móvil (lista consolidada en `docs/TESTING.md`); Fase 4 sigue pendiente de verificación manual.

## Sesión 25 — Fase 6: formato v4, motor de combate, eventos y scripts controlados (2026-12-17)
- **Motivo:** iniciar la Fase 6 por la lógica pura desacoplada de UI y Phaser, con datos de proyecto versionados.
- **Decisión (D-030):** proyecto v4 (habilidades, combates, scripts, eventos por mapa, categoría/estado de movimiento y habilidad de criatura), estados quemadura/veneno/parálisis/sueño, motor de combate puro con RNG inyectable (`battle.ts`, `ai.ts`, `battleFlow.ts`), motor de eventos y DSL controlado sin `eval` (`src/events/`), y guardado v3 con variables y eventos completados que migra v1/v2.
- **Lógica:** `src/combat/battle.ts`, `ai.ts`, `battleFlow.ts`; `src/events/scriptParser.ts`, `eventEngine.ts`; `src/projects/{model,validate,sampleProject}.ts` v4 con migración v1/v2/v3; `src/rpg/gameState.ts` y `src/storage/saveCodec.ts` v3.
- **Pruebas:** `tests/unit/combat.test.ts` (14), `tests/unit/events.test.ts` (13), `tests/unit/eventOps.test.ts` (4); actualizadas `project.test.ts`, `save.test.ts`, `mapOps.test.ts` y `creatureLogic.test.ts`.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 24 archivos / 297 pruebas en verde; `npm run build` correcto.

## Sesión 26 — Fase 6: integración jugable, superposición de combate y pestaña Eventos (2026-12-17)
- **Motivo:** hacer jugable el combate y editables los eventos, combates y scripts desde la interfaz táctil.
- **Motor y escena:** `events.ts` cambia `rpg:encounter` por `rpg:battle`; `RpgGameHandle` expone `submitBattleTurn` y `closeBattle`; `RpgScene` inicia combate salvaje al pisar hierba, ejecuta eventos `map-start`/`enter-tile`/`interact` con diálogos, objetos, dinero, variables, sonido, animación, teletransporte y combate de entrenador, y bloquea movimiento/interacción durante el combate.
- **Interfaz:** `StudioApp` añade superposición de combate (rivales, activos, PS, estados, movimientos/PP, cambio, curación, captura, huida, plan de órdenes en dobles, registro y Continuar), bloqueo de guardado durante combate y pestaña **Eventos**; nueva `EventEditorView` (eventos por mapa, combates y scripts); `RpgDataEditorView` añade **Habilidades** y campos de categoría/estado de movimiento; `CreatureEditorView` añade selector de habilidad; `src/editor/eventOps.ts` con operaciones puras y guardas de uso; estilos `.rpg-battle-*` y `.ev-*`.
- **Documentación:** `docs/DECISIONS.md` (D-030), `docs/ARCHITECTURE.md` (sección 25), `docs/ROADMAP.md` (Fase 6 implementada con verificación manual pendiente), `docs/TESTING.md` (listas de Fase 6), `README.md` y este registro.
- **Verificación automática:** `npm run typecheck` sin errores; `npm test` 24 archivos / 297 pruebas en verde; `npm run build` correcto; servidor Vite 200.
- **Pendientes:** verificación manual de la Fase 6 en el móvil (lista consolidada en `docs/TESTING.md`); Fases 4 y 5 siguen pendientes de verificación manual. Sin animaciones de sprites en combate ni acciones de evento de movimiento de personajes (futuras fases).

## Próxima tarea concreta
Verificación manual en el móvil de la Fase 6 con la lista consolidada de `docs/TESTING.md` (y de las Fases 4 y 5 si siguen pendientes). Si se acepta, iniciar la Fase 7 (exportación de juego web independiente) planificando antes la decisión arquitectónica correspondiente.
