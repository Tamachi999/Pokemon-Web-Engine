# DECISIONS.md — Registro de decisiones técnicas

## D-001 — Editor web
**Estado:** CONFIRMADA  
Pokémon RPG Studio funcionará completamente en el navegador. No se requiere una aplicación de escritorio.

## D-002 — Biblioteca inicial incluida
**Estado:** CONFIRMADA  
El producto incluirá una biblioteca inicial de recursos. La importación de paquetes externos será opcional.

## D-003 — Motor gráfico: Phaser 4.3.0
**Estado:** CONFIRMADA (2026-12-16)  
**Contexto:** la última versión estable en npm era Phaser 4.3.0 (publicada 2026-12-10; rama 4.x estable desde 4.0.0 en abril de 2026). Phaser 3.90.0 (mayo 2025) es la última 3.x.  
**Alternativas:** Phaser 3.90.0 (más documentación histórica, sin soporte activo de la rama), construir render propio (descartado).  
**Decisión:** fijar `phaser` en `4.3.0` exacto.  
**Comprobaciones realizadas:**
- Tipos TypeScript incluidos en el paquete (`types/phaser.d.ts`).
- Se verificó en los tipos la presencia de: `Tilemaps.Tilemap`, `addTilesetImage`, `createLayer`, `ArcadePhysics`, `addCollider`, `Camera.startFollow`, `Sound.BaseSoundManager.play`, `Input.Keyboard.addKeys`, `Animations`, `Loader`.
- La guía de migración 3→4 afecta a pipelines WebGL personalizados, FX/máscaras, tint (`setTintFill` eliminado), `Geom.Point` (sustituido por `Vector2`), `Math.TAU`, `DynamicTexture.render()`, `roundPixels` por defecto `false`. No usaremos pipelines personalizados ni FX en el núcleo inicial.
- El renderer Canvas está deprecado en 4.x; se exige WebGL (base actual en navegadores y WebView modernos).
**Consecuencias:** no se usa API de Phaser 3 obsoleta en 4; cualquier ejemplo de Phaser 3 se contrasta con los tipos instalados antes de copiarlo.

## D-004 — TypeScript 6.0.3, Vite 8.4.4 y Vitest 5.1.2
**Estado:** CONFIRMADA (2026-12-16)  
**Contexto:** el entorno de desarrollo es Termux sobre Android arm64 con Node 26.14.0. `typescript@7.0.2` (compilador nativo) no incluye binario `@typescript/typescript-android-arm64` y `tsc` falla al arrancar; se comprobó ejecutándolo.  
**Alternativas:** TypeScript 7.0.2 (no ejecutable en este entorno), TypeScript 5.9.3 (estable anterior).  
**Decisión:** `typescript` `6.0.3` (última versión con compilador JavaScript, compatible con Termux), `vite` `8.4.4`, `vitest` `5.1.2`. Versiones exactas (sin `^`). `moduleResolution: "bundler"`, `strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`.  
**Consecuencias:** la configuración de Vite y Vitest va en archivos separados (`vite.config.ts` y `vitest.config.ts`) para no mezclar tipos. Al migrar a TypeScript 7 más adelante, revisar opciones eliminadas en TS 6/7.

## D-005 — Offline-first
**Estado:** CONFIRMADA COMO OBJETIVO  
Las funciones locales deberán operar sin conexión después de la primera carga. Evaluar Service Worker, IndexedDB y OPFS según compatibilidad y pruebas. El Service Worker no forma parte de la Fase 1; se incorporará cuando existan biblioteca y proyectos persistentes.

## D-006 — Multijugador posterior
**Estado:** CONFIRMADA  
El multijugador se implementará después de estabilizar el motor local y los sistemas RPG.

## D-007 — Persistencia de la Fase 1: localStorage versionado
**Estado:** CONFIRMADA (2026-12-16)  
**Contexto:** la Fase 1 solo requiere guardado local básico de una partida (posición, dirección, flags). El formato de proyecto y la biblioteca todavía no existen como datos persistentes.  
**Decisión:** guardar la partida en `localStorage` con formato JSON versionado (`formatVersion`), validación estricta al leer y un módulo de almacenamiento aislado (`src/storage/`) independiente de la UI y del motor.  
**Consecuencias:** IndexedDB (proyectos, recursos y metadatos) se introducirá en la fase de biblioteca; el almacén de partidas es sustituible sin tocar el juego. No se guardan datos de proyecto en `localStorage`.

## D-008 — Pruebas: Vitest para lógica; E2E pendiente
**Estado:** CONFIRMADA (2026-12-16)  
**Decisión:** pruebas unitarias e de integración de dominio con Vitest en entorno `node` (sin DOM, sin Phaser). Los módulos con dependencia del navegador se prueban mediante adaptadores inyectables.  
**Pendiente:** Playwright/E2E no se instala en la Fase 1 por limitaciones del entorno Termux (sin navegador automatizable); la verificación en navegador se hace manualmente. Se reevaluará al añadir la capa de editores.

## D-009 — Recursos de la biblioteca inicial generados por script
**Estado:** CONFIRMADA (2026-12-16)  
**Decisión:** los recursos iniciales (tileset, sprites de personaje/NPC, música y efectos) se generan de forma determinista con `tools/assets/generate-assets.mjs` (PNG y WAV), se guardan en `public/assets/` y se describen en el manifiesto tipado `src/assets/library.ts`.  
**Consecuencias:** cada recurso tiene ID, categoría, etiquetas, formato, dimensiones, ruta y versión. Regenerar con `npm run assets:generate`.

## D-010 — Estructura de módulos inicial
**Estado:** CONFIRMADA (2026-12-16)  
Se crean solo los módulos con contenido real: `src/app/` (UI), `src/engine/` (adaptador Phaser y escenas), `src/projects/` (modelo y proyecto de ejemplo), `src/assets/` (manifiesto de biblioteca), `src/storage/` (persistencia), `src/shared/` (utilidades puras), `tools/assets/` (generación de recursos) y `tests/unit/`. `src/editors/`, `src/rpg/` y `src/multiplayer/` se crearán cuando tengan funcionalidad que implementar.

## D-012 — Controles, interacción y límites del prototipo de Fase 1
**Estado:** CONFIRMADA (2026-12-16)  
**Contexto:** primer prototipo jugable sin editores ni biblioteca dinámica todavía.  
**Decisión:**
- Movimiento en cuatro direcciones sobre un solo eje por vez (prioridad de lectura: arriba, abajo, izquierda, derecha). Velocidad y zoom salen de `project.game`.
- La interacción se lee con `E`/`Espacio` sobre la casilla enfrentada y resuelve primero NPC y luego cartel. No existe aún sistema de eventos/scripts; la interacción directa se reemplazará en Fase 6 sin cambiar el modelo de proyecto.
- La UI no importa Phaser: consume `StudioBus` (eventos `hud:message`, `game:ready`) y el handle `RpgGameHandle` (`getSnapshot`, `resetToSpawn`, `playSaveSfx`, `destroy`).
- Guardado: `mapId`, posición en píxeles, dirección, flags (`talkedToNpc`, `readSign`, `interactions`) y fecha ISO. Solo existe la versión 1 del formato de guardado.
- La escena se registra como instancia de `RpgScene` en `config.scene` (Phaser 4 la acepta vía `createSceneFromInstance`), con los datos inyectados por constructor.
**Consecuencias:** el guardado y la UI sobreviven a cambios internos del motor; ampliar el estado persistido exige subir `SAVE_FORMAT_VERSION` y migrar en `migrateSave`.

## D-013 — Biblioteca de la Fase 2: catálogo unificado, IndexedDB e importación validada
**Estado:** CONFIRMADA (2026-12-16)  
**Contexto:** la Fase 2 exige encontrar, previsualizar, importar y usar recursos en el proyecto sin añadir dependencias. El servidor de desarrollo se usa desde el móvil por HTTP en la red local, donde `crypto.subtle` no está disponible (contexto no seguro).  
**Alternativas:** guardar recursos importados en `localStorage` como base64 (descartado: cuota ~5 MB y coste de memoria); usar OPFS (descartado por ahora: más complejo y sin necesidad para archivos de hasta 24 MB); confiar en `crypto.subtle`/`crypto.randomUUID` (descartado: no disponibles en HTTP por LAN); usar librerías externas de hash/IDB (descartado: no aportan ventaja).  
**Decisión:**
- **Catálogo unificado:** `LibraryItem` (`src/library/model.ts`) representa tanto recursos incluidos (manifiesto `src/assets/library.ts`) como importados. El manifiesto añade `thumbnailPath` (`public/assets/thumbs/*.png`, 128×128 generadas por `tools/assets/generate-assets.mjs`), y `ResourceFormat` (`png`/`wav`/`mp3`/`ogg`/`m4a`/`flac`).
- **Persistencia:** IndexedDB `pokemon-rpg-studio` v1 con almacenes `resources` (registros con Blob, clave `id`) y `project-overrides` (clave `projectId`). Todo registro leído se valida (`parseImportedRecord`, `parseProjectOverrides`) antes de usarse. Si IndexedDB no abre, la sesión continúa con `MemoryLibraryStore` y se avisa en la UI; nunca se escriben datos de proyecto en `localStorage`.
- **Favoritos:** preferencia de UI en `localStorage` (`pokemon-rpg-studio:library:favorites`), JSON validado; no es dato del proyecto.
- **Importación:** PNG (firma e IHDR, ≤ 1024×1024 px, máx. 2 MB) y audio (máx. 24 MB y 120 s): WAV PCM de 8/16/24/32 bits o coma flotante de 32 bits (1–2 canales, 8000–96000 Hz, incluido `WAVE_FORMAT_EXTENSIBLE`), MP3 (con o sin ID3), OGG Vorbis/Opus, FLAC y M4A de solo audio (se rechaza MP4 con pista de vídeo). Los formatos comprimidos se validan por firma/contenedor en lógica pura y, en el navegador, se comprueba que el audio se decodifica y se mide su duración con un elemento `Audio` antes de aceptarlo. El selector de archivos usa `accept` con `audio/*` y extensiones para que los proveedores de Android muestren los audios. Metadatos: nombre y categoría obligatorios; descripción y etiquetas opcionales (máx. 8). Duplicados detectados por SHA-256 (implementación propia pura en JS, `src/library/sha256.ts`) frente a importados e incluidos. ID `imp-<slug>` con sufijo numérico. Miniaturas de PNG importado generadas con canvas 2D del navegador (data URL); los audios importados usan un icono de respaldo (sin forma de onda generada).
- **Uso en el proyecto:** los cambios desde la biblioteca se modelan como `ProjectOverrides` (`musicResourceId`, `playerSpriteResourceId`, `tilesetResourceId`) que se aplican en tiempo de ejecución sobre el proyecto base con `applyProjectOverrides` (sin modificar el modelo del proyecto ni el validador). Compatibilidad estricta: audio para música; PNG 48×64 (4×3 fotogramas de 16×16) para el protagonista (reasigna sus animaciones de caminar); PNG 64×32 (8 tiles de 16×16) para el tileset. Los ajustes se persisten en IndexedDB y se descartan al cargar si apuntan a recursos inexistentes. Aplicar un ajuste reinicia Phaser conservando la posición y flags actuales (snapshot). "Restaurar proyecto original" borra los ajustes. No se puede eliminar un recurso importado en uso.
- **Motor:** `RpgScene` carga la unión de recursos del proyecto (`collectProjectResourceIds`) resolviéndolos con un `ResourceResolver` inyectado (incluidos por ruta estática, importados por blob URL); si falta un recurso muestra un diálogo bloqueante. `setInputEnabled(false)` detiene entrada y música del juego mientras la biblioteca está visible (y `scale.refresh()` al volver). Se retiran las capturas de teclado (`removeCapture`) para escribir en buscadores y formularios.
- **Carga bajo demanda:** las tarjetas usan miniaturas ligeras; la imagen completa o el audio solo se solicitan al abrir el detalle o pulsar "Escuchar". La UI usa `textContent` para datos del usuario, nunca `innerHTML`.  
**Consecuencias:** los recursos importados y los ajustes viven solo en el navegador actual (sin exportación todavía, Fase 7); la edición de metadatos y la eliminación de recursos en uso requerirán flujos específicos. IndexedDB no se prueba en Node: la lógica se prueba con `MemoryLibraryStore` inyectado y la capa IDB queda pendiente de verificación manual en navegador. Los límites de 2 MB (imágenes) y 24 MB (audio) mantienen la biblioteca ligera sin impedir sonidos de duración normal.

## D-014 — Integración futura con PokéAPI (requisito anotado, no implementado)
**Estado:** ANOTADA (2026-12-16)  
**Contexto:** requisito indicado por el usuario para más adelante en el proyecto: el motor se conectará a PokéAPI para descargar recursos; el cliente descargará solo los que necesite, agrupados por categorías y generaciones; además el motor vendrá con unos pocos recursos de PokéAPI incluidos de inicio.  
**Decisión (alcance anotado):**
- Nueva fuente de recursos remota (PokéAPI) que convivirá en la biblioteca con los recursos incluidos y los importados por el usuario.
- Catálogo remoto agrupado por **categoría** y **generación**.
- Descarga **bajo demanda en el cliente**: solo se piden los recursos que el proyecto o la vista necesiten, con caché local (IndexedDB, nunca `localStorage`) para reutilizarlos y permitir su uso sin volver a descargarlos.
- El motor incluirá un **conjunto inicial reducido** de recursos de PokéAPI empaquetados, disponible sin conexión.
- El motor seguirá consumiendo recursos por ID a través del `ResourceResolver`; la procedencia (incluido, importado o PokéAPI) no debe filtrarse a la escena.
**Pendiente de decidir al planificarlo:** fase de la hoja de ruta, endpoints y tipos de recurso concretos (sprites, iconos, sonidos, datos), formato de caché y claves, política de reintentos/límite de peticiones, comportamiento sin red y validación de respuestas. No se instala ninguna dependencia ni se escribe código de integración todavía.  
**Consecuencias:** cualquier diseño de la biblioteca o del motor que se haga antes de esa fase debe mantener el catálogo desacoplado de la fuente y la carga por ID, para poder añadir el proveedor PokéAPI sin rehacer la escena ni la UI.

## D-015 — Editor de mapas de la Fase 3: proyecto v2, IndexedDB v2 y operaciones puras
**Estado:** CONFIRMADA (2026-12-16)  
**Contexto:** la Fase 3 necesita editar visualmente mapas por capas, pintar/borrar, seleccionar y copiar/pegar, marcar colisiones, colocar NPC/carteles/inicio, conectar mapas y guardar el proyecto para reabrirlo y ejecutarlo con Phaser sin añadir dependencias. Hasta ahora el proyecto era inmutable (`createSampleProject`) y solo se persistían ajustes de biblioteca.  
**Alternativas:** guardar el proyecto en `localStorage` (descartado: dato de proyecto y cuota pequeña, incumple D-007/D-013); guardar el proyecto como recurso importado (descartado: mezcla catálogo con datos de proyecto); permitir ediciones que invaliden el proyecto y validar solo al ejecutar (descartado: rompería la vista previa y el guardado); editar el JSON a mano (descartado: no es editor visual); usar librerías de canvas/estado externas (descartadas: Canvas 2D y el DOM actual bastan).  
**Decisión:**
- **Modelo de proyecto v2:** `PROJECT_FORMAT_VERSION = 2`. Cada mapa añade `connections: MapConnection[]` (`direction` del borde de salida, `targetMapId`, `targetTileX`, `targetTileY`). Las capas ya eran una lista ordenada (`layers[0]` es el suelo); se mantiene el formato de datos `filas × columnas` con `-1` = vacío y se documenta que el suelo sigue siendo la capa 0. Cada capa tiene `id` y `name` únicos. `migrateProject` convierte proyectos v1 añadiendo `connections: []`; `parseProject` migra y valida. `validateProject` acepta una lista de recursos conocidos (`KnownProjectResource[]`, incluidos los importados de la biblioteca) además del manifiesto incluido. Las colisiones se comprueban en todas las capas; los destinos de conexión deben existir, estar dentro de límites, ser transitables y no estar ocupados por NPC/cartel; no puede haber dos conexiones con la misma dirección en un mapa.
- **Límites del editor (lógica pura, `src/editor/mapOps.ts`):** mapas de 1 a 64 casillas por lado, hasta 8 capas, nombres de mapa ≤ 60, capas ≤ 40, NPC ≤ 60 con hasta 8 líneas de 200 caracteres, carteles ≤ 240 caracteres. Todas las operaciones son puras (devuelven proyecto nuevo o `{ ok: false, error }`), no mutan la entrada y rechazan cambios que dejarían el proyecto inválido (p. ej. bloquear el inicio o un destino de conexión, redimensionar dejando entidades fuera, borrar un mapa con conexiones entrantes o el último mapa). Editar un tile en una capa superior que bloquee el inicio/destino se detecta por el validador al guardar/probar; la UI valida el borrador con `validateProject` antes de persistir.
- **Persistencia de proyectos:** IndexedDB `pokemon-rpg-studio` sube a **versión 2** añadiendo el almacén `projects` (clave `projectId`, registro `{ projectId, project, updatedAt }`), conservando `resources` y `project-overrides` (apertura compartida en `src/storage/studioDb.ts`; `onupgradeneeded` crea los almacenes que falten). `IndexedDbProjectStore` valida al leer con `parseProject` y el catálogo de recursos conocido; si el registro no es válido o falta un recurso, devuelve `null` y no se sobrescribe hasta que el usuario guarde. Sin IndexedDB se usa `MemoryProjectStore` (solo sesión) avisando en la UI. `localStorage` sigue reservado a preferencias de UI y partida guardada. El proyecto efectivo de ejecución es siempre `applyProjectOverrides(proyectoEditado, overridesBiblioteca)`.
- **Flujo de guardado y vista previa:** el editor trabaja sobre un borrador en memoria con indicador de cambios sin guardar. "Guardar" valida con `validateProject` (con los recursos de la biblioteca), persiste el proyecto base y reinicia la partida (se borra la partida guardada de `localStorage` porque la geometría del mundo puede haber cambiado). "Probar mapa" guarda igual y monta Phaser en la pestaña Jugar empezando en el mapa seleccionado (`startMapId` en `RpgSceneData`, sin snapshot). Al recargar se abre el último proyecto guardado; si no existe, el proyecto de ejemplo.
- **Editor visual (`MapEditorView`):** canvas 2D propio con zoom (12–40 px/casilla), cuadrícula y composición de todas las capas (con opción "Aislar capa"); la capa activa recibe pintar/borrar/seleccionar/pegar. Herramientas: pintar, borrar, seleccionar, pegar, NPC, cartel, inicio, edición de colisiones del tileset y "Mover vista" (desplazar el lienzo con zoom alto). Los tiles se dibujan desde la imagen del tileset resuelta por la biblioteca (incluido el ajuste de tileset); si falta la imagen se dibuja un marcador de respaldo. NPC/carteles/inicio se muestran como marcadores sobre el canvas y se editan en formularios DOM (nada de `innerHTML` con datos del usuario). Los cambios de mapa, capa, tamaño y conexiones usan las operaciones puras.
- **Motor:** `RpgScene` crea una capa de tilemap por cada capa del mapa con colisiones en todas ellas y aplica límites físicos al tamaño del mapa. Las conexiones se activan al pisar la casilla del borde correspondiente mientras se avanza en esa dirección: se reconstruyen capas/NPCs/colisiones del mapa destino conservando flags y música, y el jugador aparece en la casilla destino mirando en la dirección de salida. El snapshot guarda el `mapId` actual, por lo que se puede guardar y recargar en cualquier mapa conectado.
**Consecuencias:** los proyectos v1 guardados en el futuro se migran automáticamente; los proyectos v2 con recursos importados solo cargan si esos recursos siguen en la biblioteca. El editor no incluye deshacer/rehacer ni exportación (Fases 4 y 7). La UI y el canvas no se pueden probar automatizadamente en Termux: la lógica pura (operaciones, validador, almacén en memoria, conexiones y transiciones de datos) se cubre con Vitest y la verificación visual/interactiva queda pendiente de prueba manual en móvil.

## D-016 — Interfaz de escritorio tipo Unity a partir de la Fase 4
**Estado:** CONFIRMADA (2026-12-16)  
**Contexto:** la Fase 3 cerró un shell mobile-first por pestañas (`Jugar / Mapa / Biblioteca`) con paneles apilados dentro de Mapa. Es funcional en teléfono, pero las Fases 4–6 añadirán editores gráficos, de audio, de criaturas, de eventos y de mundos con muchas herramientas a la vez. El usuario quiere evolucionar hacia una interfaz tipo Unity (paneles acoplados, jerarquía, viewport, inspector y recursos/consola). `MASTER_PLAN.md` ya fija interfaz web que prioriza ordenador y se adapta a tablet y teléfono.  
**Alternativas:** rediseñar ya en la Fase 3 (descartado: retrasaría la verificación del editor de mapas y aún hay pocos paneles); mantener pestañas para siempre (descartado: no escala a los editores de las Fases 4–6); añadir librerías de docking/gestión de paneles (descartado: dependencia nueva injustificada; el DOM actual con CSS Grid/Flex y eventos de puntero cubre el layout).  
**Decisión:**
- El shell se rediseñará al inicio de la **Fase 4**, antes o junto con los editores gráficos, manteniendo el motor y la lógica pura sin cambios de contrato.
- **Escritorio/tablet (pantallas anchas):** espacio de trabajo con paneles acoplados tipo Unity: **Jerarquía** (mapas, capas, NPCs, eventos), **Viewport** central (canvas del editor o juego), **Inspector** (propiedades del elemento seleccionado) y **Recursos/Consola** (biblioteca, validación y mensajes). Paneles redimensionables o colapsables con CSS y punteros; sin dependencias externas.
- **Teléfono:** los mismos paneles como cajones/pestañas desplegables para no sacrificar el uso táctil; el viewport ocupa el espacio principal.
- Las pestañas actuales (`Jugar / Mapa / Biblioteca`) se conservan hasta que el nuevo shell esté operativo; `MapEditorView`, `LibraryView` y `StudioApp` se adaptan progresivamente sin reescribir las operaciones puras.
- No se instalan librerías de UI ni de docking. El estado del layout (panel activo, tamaños) es preferencia de UI y puede guardarse en `localStorage`, nunca datos de proyecto.
**Consecuencias:** la interfaz actual no es la definitiva; la Fase 4 incluye el rediseño como tarea previa o paralela a los editores. La verificación de la Fase 3 sigue pendiente en móvil antes de iniciar la Fase 4.

## D-017 — Editor de pixel art de la Fase 4: núcleo puro, PNG propio y guardado en biblioteca
**Estado:** CONFIRMADA (2026-12-17)  
**Contexto:** la Fase 4 exige crear o modificar un recurso gráfico, guardarlo en la biblioteca y usarlo en el juego, sin añadir dependencias y con uso táctil en móvil. La biblioteca ya admitía importar PNG (≤ 1024×1024 px y 2 MB) pero no editarlos ni actualizar un importado existente; los recursos incluidos no se deben modificar en su sitio.  
**Alternativas:** usar una librería de dibujo/pixel art (descartada: dependencia nueva innecesaria); guardar el lienzo como Data URL en `localStorage` (descartado: cuota y formato incorrecto); editar directamente el PNG incluido (descartado: los incluidos son de solo lectura y se sirven como archivos estáticos); tratar cada guardado como una importación nueva (descartado para recursos importados: duplicaría recursos y rompería los ajustes del proyecto que apuntan a su ID); comprimir el PNG con el motor zlib de Node (no existe en el navegador).  
**Decisión:**
- **Núcleo puro (`src/editor/`):** `pixelOps.ts` trabaja sobre un buffer RGBA mutable (`Uint8Array`, filas de `width × height × 4`) con operaciones sin DOM: pincel de tamaño 1–4, borrador (color transparente), línea Bresenham, rectángulo (contorno), relleno por 4 vecinos, simetría horizontal/vertical (incluida la diagonal al activar ambas), lectura de píxel para cuentagotas, extracción de paleta por frecuencia, recuento de píxeles opacos y conversión hex/CSS (`#rgb`, `#rrggbb`, `#rrggbbaa`). Las escrituras fuera de límites se ignoran. `pngCodec.ts` codifica PNG RGBA de 8 bits (IHDR + IDAT + IEND, filtro 0, bloques deflate almacenados, CRC32 y Adler32 propios) de forma determinista; se verifica en Node con `node:zlib.inflateSync`. El límite del editor es **512 px por lado** para que un lienzo máximo sin comprimir quede por debajo de 2 MB y pase la validación de importación de la biblioteca.
- **Vista (`src/app/PixelEditorView.ts`):** canvas 2D solo para mostrar y recibir punteros; el estado del dibujo es el buffer puro. Herramientas: lápiz, borrador, relleno, cuentagotas (copia el color y vuelve al lápiz), línea, rectángulo y mover (desplaza el lienzo ampliado sin dibujar). Opciones: pincel 1–4 px, paleta de 16 colores por defecto más los colores más usados del lienzo y el color actual, selector de color, cuadrícula (zoom ≥ 4), zoom 1–24× con límite según el tamaño para no pasar de 1536 px de lado en pantalla, simetría ↔/↕, deshacer/rehacer (50 pasos en memoria) y aviso de cambios sin guardar. Lienzos nuevos: tileset 64×32 y spritesheet 48×64 (los tamaños que acepta el proyecto). También abre cualquier PNG de la biblioteca de hasta 512 px por lado: los importados se editan directamente y los incluidos se abren como copia con otro nombre; al guardar una copia o un lienzo nuevo se crea un recurso importado. No hay todavía selección, capas, tamaños personalizados en la UI, importación de archivo dentro del editor ni exportación a archivo (el PNG se guarda en la biblioteca; quedan para el resto de la Fase 4/7).
- **Guardado en biblioteca:** `LibraryService.updateImported(id, request)` conserva el ID y la fecha de importación del recurso importado, revalida el PNG y los metadatos con las mismas reglas que la importación, evita duplicados con otros recursos (ignorando el propio ID), escribe el nuevo registro con su Blob y miniatura, sustituye el elemento en la lista y revoca la blob URL anterior si cambia. Los recursos incluidos nunca se modifican. El botón «Abrir en editor de pixel art» del detalle de la biblioteca (solo PNG) cambia a la pestaña **Pixel** y carga el recurso.
- **Uso en el juego y compatibilidad:** las ranuras del proyecto siguen siendo las de D-013 (`music`, `playerSprite` 48×64, `tileset` 64×32). Se extrae `slotShapeIncompatibility(categoría, dimensiones, ranura)` de `overrides.ts` para reutilizarla: si el recurso editado está aplicado a una ranura y el nuevo lienzo (categoría o tamaño) deja de ser compatible, el editor bloquea el guardado con un mensaje en lugar de dejar el proyecto con un ajuste inválido. Tras guardar, `StudioApp` refresca la biblioteca y, si el recurso está en uso en el proyecto efectivo (`collectProjectResourceIds`), reinicia Phaser conservando el snapshot actual. Aplicar un recurso nuevo al proyecto se sigue haciendo desde el detalle de la biblioteca.
- **UI:** nueva pestaña **Pixel** en el shell tipo Unity; el Inspector muestra el contexto del lienzo (tamaño, modo nuevo/importado, herramienta, color, pincel, zoom, cuadrícula, simetría, paleta, píxeles pintados y estado de guardado). Sin `innerHTML` con datos del usuario y sin dependencias nuevas. El estado del editor y el historial de deshacer viven solo en memoria de la sesión.
**Consecuencias:** la lógica pura del editor y el PNG se prueban en Node; canvas, punteros táctiles, miniaturas, IndexedDB y el reinicio del juego requieren verificación manual en navegador/móvil (lista en `docs/TESTING.md`). Editar un PNG de más de 512 px se rechaza con aviso. Un guardado nuevo idéntico a un recurso incluido se rechaza como duplicado (igual que la importación); para actualizar un importado no hay conflicto consigo mismo. Los recursos importados ya pueden cambiar de metadatos al editarlos. La edición de audio no se cubre aquí.

## Plantilla para nuevas decisiones
### D-XXX — Título
- Estado: PROPUESTA / CONFIRMADA / RECHAZADA
- Contexto:
- Alternativas:
- Decisión:
- Consecuencias:
- Fecha:
