# ARCHITECTURE.md — Arquitectura técnica inicial

## 1. Objetivo

Definir límites claros entre la aplicación de edición, el motor de ejecución, los recursos, los proyectos y los sistemas RPG.

## 2. Capas

### Aplicación (UI)
Gestiona navegación, paneles, formularios, ventanas, selección de proyectos y estado del espacio de trabajo. No debe contener reglas del juego.

### Dominio del editor
Modela mapas, capas, tilesets, sprites, animaciones, eventos, criaturas y objetos. Debe poder probarse sin iniciar Phaser cuando sea posible.

### Motor de ejecución
Phaser ejecuta escenas y renderiza el juego. Adaptadores propios traducen los datos del proyecto a objetos y escenas Phaser.

### Sistemas RPG
Lógica independiente de presentación para criaturas, captura, combate, inventario, misiones y progresión.

### Biblioteca y recursos
Manifiestos, metadatos, importadores, exportadores, miniaturas y carga bajo demanda.

### Persistencia
Repositorios de proyectos y recursos sobre IndexedDB; evaluar OPFS para archivos grandes. Definir migraciones y versiones de esquema.

## 3. Reglas de dependencia

- La UI puede utilizar servicios de dominio.
- Los editores manipulan modelos de proyecto, no instancias internas de Phaser directamente.
- El adaptador Phaser consume datos de proyecto y crea la ejecución.
- Los sistemas RPG no deben depender de componentes visuales.
- El almacenamiento no debe depender de la UI.
- Los formatos exportados no deben requerir el editor.

## 4. Modelo de proyecto

Cada proyecto debe tener:
- `projectId` estable;
- nombre y versión del formato;
- configuración de juego;
- referencias a recursos;
- mapas;
- entidades;
- datos RPG;
- eventos;
- configuración de audio;
- dependencias.

Definir esquemas versionados y validación de datos. No cambiar formatos persistidos sin migración.

Estado actual (formato v2, D-015): cada mapa tiene `layers` (ordenadas; la 0 es el suelo), `npcs`, `signs`, `connections` (`direction`, `targetMapId`, `targetTileX`, `targetTileY`), `playerSpawn` y su tileset. `migrateProject` añade `connections: []` a proyectos v1 antes de validar. Las colisiones son propiedades del tileset (`tilesets[].collides`) y se aplican en todas las capas del mapa.

## 5. Biblioteca

La biblioteca integrada debe incluir un manifiesto con ID, categoría, etiquetas, formato, dimensiones y ruta del recurso. Los proyectos deben referenciar recursos por ID, no por rutas frágiles.

Al editar un recurso compartido, ofrecer una copia dentro del proyecto o una modificación explícita de la biblioteca. Evitar que una edición rompa otros proyectos.

## 6. Offline

Usar Service Worker para los recursos de la aplicación y almacenamiento local para proyectos. Distinguir:
- archivos estáticos de la aplicación;
- recursos base incluidos (con posibilidad de versión modificada por navegador, D-018);
- recursos importados;
- datos de proyecto;
- caché temporal.

Manejar cuotas, errores de almacenamiento, exportación de copias de seguridad y recuperación.

## 7. Phaser

Antes de fijar versión:
- revisar versión estable;
- confirmar soporte de TypeScript y Vite;
- revisar API de Arcade Physics, tilemaps, audio, escenas y cámara;
- crear prototipo de rendimiento;
- fijar versión exacta en dependencias.

No acoplar los modelos del editor a las clases Phaser. Crear adaptadores.

## 8. Multijugador

Mantenerlo fuera del núcleo inicial. Diseñar interfaces para sincronización futura, pero no introducir servidor ni complejidad de red en las primeras fases.

## 9. Rendimiento

- Carga bajo demanda.
- Miniaturas para bibliotecas.
- Evitar decodificar todos los sprites al abrir el estudio.
- Liberar texturas y audio no utilizados.
- Probar en dispositivos modestos.
- Medir antes de optimizar.

## 10. Decisiones pendientes

Registrar toda decisión importante en `DECISIONS.md`, incluyendo alternativas, consecuencias y fecha.

## 11. Estructura implementada (Fases 1–4)

```text
src/
├── main.ts                 punto de entrada: monta la app
├── app/
│   ├── StudioApp.ts        shell DOM, pestañas Jugar/Mapa/Biblioteca/Pixel/Sprite, guardado, proyecto, ajustes y montaje del juego; no importa Phaser directamente
│   ├── MapEditorView.ts    editor de mapas (canvas 2D, paleta, capas, entidades, conexiones); solo DOM/Canvas
│   ├── PixelEditorView.ts  editor de pixel art y de sprites 48×64 (canvas 2D, herramientas, fotogramas, vista previa, metadatos y guardado en biblioteca); solo DOM/Canvas
│   ├── LibraryView.ts      UI de biblioteca (lista, filtros, favoritos, detalle, importación); solo DOM
│   ├── thumbnails.ts       miniaturas 128×128 con canvas 2D para PNG importados
│   └── styles.css
├── editor/
│   ├── mapOps.ts           operaciones puras e inmutables del editor de mapas + límites
│   ├── pixelOps.ts         buffer RGBA y operaciones puras de dibujo, selección/portapapeles, simetría y paleta
│   ├── pixelDocument.ts    documento con capas, composición alfa, instantáneas e historial acotado
│   ├── spriteOps.ts        operaciones puras de spritesheets (rejilla configurable, fotogramas, volteo, secuencia de caminar 48×64)
│   └── pngCodec.ts         codificador PNG RGBA puro (CRC32/Adler32, bloques deflate almacenados)
├── engine/
│   ├── events.ts           StudioBus: eventos tipados motor -> UI
│   ├── resourceSource.ts   EngineResourceSource, ResourceResolver y resolvedor del manifiesto incluido
│   ├── rpgGame.ts          fábrica de Phaser.Game y handle público (incl. setInputEnabled y startMapId)
│   └── scenes/RpgScene.ts  adaptador: tilemap multicapa, jugador, NPCs, cámara, audio, interacción, conexiones entre mapas
├── library/
│   ├── model.ts            LibraryItem e ImportedResourceRecord (versión 1)
│   ├── catalog.ts          catálogo común incluidos + importados
│   ├── query.ts            normalización, etiquetas, búsqueda y filtros puros
│   ├── sha256.ts           SHA-256 puro en JS (sin Web Crypto)
│   ├── importResource.ts   inspección PNG/audio (WAV, MP3, OGG, M4A, FLAC), metadatos, IDs y parseo de registros
│   ├── stores.ts           contratos de almacén y MemoryLibraryStore
│   ├── indexedDbStore.ts   LibraryStore sobre IndexedDB (almacenes resources y project-overrides)
│   ├── favorites.ts        favoritos en localStorage (preferencia de UI)
│   └── libraryService.ts   alta/actualización/baja de importados, duplicados, overrides y respaldo en memoria
├── projects/
│   ├── model.ts            modelo versionado (formato v2, independiente de Phaser)
│   ├── validate.ts         validación estricta, recursos conocidos y migración v1 -> v2
│   ├── projectStore.ts     contrato ProjectStore y MemoryProjectStore
│   ├── sampleProject.ts    proyecto "starter-pradera" (mapa ASCII 20x15)
│   ├── resources.ts        IDs de recursos necesarios para ejecutar un proyecto
│   └── overrides.ts        ajustes de proyecto (música, sprite, tileset), compatibilidad y forma de recursos
├── assets/library.ts       manifiesto de biblioteca (IDs, metadatos, miniaturas)
├── storage/
│   ├── studioDb.ts         apertura compartida de IndexedDB "pokemon-rpg-studio" v2 (resources, project-overrides, projects)
│   ├── indexedDbProjectStore.ts  ProjectStore sobre IndexedDB (almacén projects)
│   ├── saveCodec.ts        serialización/validación/migración pura del guardado
│   └── saveStore.ts        almacén sobre Storage inyectable (localStorage en navegador)
└── shared/
    ├── grid.ts             direcciones, tiles y conversiones de coordenadas
    └── emitter.ts          emisor de eventos tipado
tools/assets/generate-assets.mjs  generador determinista de PNG/WAV originales y miniaturas
tests/unit/                       pruebas Vitest de dominio, guardado, recursos, biblioteca y editor
public/assets/                    recursos generados; public/assets/thumbs/ miniaturas 128×128
```

Reglas respetadas:
- la UI (`app/`) no importa Phaser; usa el bus de eventos y `RpgGameHandle`;
- el dominio (`editor/`, `library/`, `projects/`, `storage/`, `shared/`, `assets/`) es puro y no depende del DOM ni de Phaser (las funciones de navegador se inyectan: almacén, creación de blob URLs, lectura de recursos); solo `storage/studioDb.ts` e `indexedDbStore.ts`/`indexedDbProjectStore.ts` usan IndexedDB y no se importan desde el dominio puro;
- el motor consume IDs de recurso resueltos por un `ResourceResolver` inyectado desde la aplicación; no conoce IndexedDB ni la biblioteca.

## 12. Flujo de la biblioteca (Fase 2)

1. `StudioApp.start()` abre la biblioteca (`LibraryService.init()`): lista de importados y ajustes del proyecto desde IndexedDB; si el almacén falla, usa `MemoryLibraryStore` para la sesión y muestra un aviso.
2. `LibraryView` consulta `LibraryService.items` (incluidos + importados) y filtra en memoria con `filterLibraryItems`. Las tarjetas cargan solo miniaturas; el detalle carga la imagen completa o crea el `Audio` al pulsar "Escuchar".
3. Importar: se lee el archivo como bytes, se inspecciona la firma/formato, se validan los metadatos, se calcula SHA-256 para evitar duplicados (incluidos e importados) y se guarda el registro con su `Blob` en IndexedDB. El PNG obtiene miniatura con canvas; los audios se comprueban con un elemento `Audio` (decodificación y duración) y usan un icono de respaldo.
4. Usar en el proyecto: `LibraryView` construye `ProjectOverrides` y llama a `StudioApp.applyLibraryOverrides()`. El servicio persiste los ajustes en IndexedDB; se aplican sobre el proyecto base con `applyProjectOverrides`, se toma el snapshot actual del juego y se vuelve a montar Phaser con ese guardado. `collectProjectResourceIds` + `ResourceResolver` cargan los recursos efectivos (incluidos o blob URLs de importados).
5. La pestaña activa controla el juego: en Biblioteca se desactiva la entrada y se pausa la música (`setInputEnabled(false)`), y se retiran las capturas de teclado para poder escribir en el buscador y los formularios.
6. Eliminar un importado solo se permite si ningún ajuste del proyecto lo usa; también se borra de favoritos y se revoca su blob URL.

## 13. Integración futura con PokéAPI (D-014, no implementada)

Requisito anotado para más adelante: el motor se conectará a PokéAPI para descargar recursos; el cliente pedirá solo los que necesite, agrupados por categoría y generación, y el motor incluirá unos pocos recursos de PokéAPI empaquetados de inicio.

Puntos de arquitectura previstos (sin código todavía):
- La procedencia del recurso (incluido, importado o PokéAPI) vive en la biblioteca/servicio; el motor sigue resolviendo IDs con `ResourceResolver` y no conoce la fuente.
- El catálogo remoto se modelará con categoría y generación, y se integrará en el catálogo unificado `LibraryItem` cuando llegue la fase.
- Los recursos descargados se cachearán en IndexedDB (almacén separado o versión nueva de la base `pokemon-rpg-studio`, con migración); `localStorage` queda reservado para preferencias de UI y la partida.
- La descarga será bajo demanda y tolerante a fallos: sin red se usan los recursos empaquetados, la caché existente o se informa del recurso no disponible sin romper el editor.
- El conjunto inicial empaquetado usará el mismo formato de manifiesto y `ResourceResolver` que los recursos incluidos actuales.

## 14. Límites conocidos de persistencia (Fases 2–3)

- Los recursos importados, los ajustes de biblioteca y el proyecto editado viven en el IndexedDB del navegador actual; todavía no hay exportación/importación de proyectos ni copias de seguridad (Fase 7).
- Los ajustes de biblioteca (`ProjectOverrides`) siguen siendo un mecanismo acotado a tres ranuras que se aplica en tiempo de ejecución sobre el proyecto editado guardado; no modifican el proyecto base.
- La partida guardada sigue en `localStorage` (`SaveStore`); al guardar cambios del proyecto desde el editor se borra para evitar posiciones inválidas tras cambiar la geometría.
- IndexedDB y `canvas.toDataURL()` no se ejecutan en Node: se verifican indirectamente con dobles y requieren comprobación manual en navegador. El Service Worker/offline completo sigue pendiente (D-005).

## 15. Flujo del editor de mapas (Fase 3)

1. Al arrancar, `StudioApp` inicializa la biblioteca, carga el proyecto guardado con `ProjectStore.load(projectId, knownResources)` (los recursos conocidos incluyen los importados de la biblioteca), lo valida/migra con `parseProject` y le aplica los ajustes de biblioteca. Si no hay proyecto válido se usa `createSampleProject()`. `MemoryProjectStore` actúa de respaldo si IndexedDB no está disponible y el editor muestra un aviso.
2. `MapEditorView` mantiene un borrador en memoria (`draft`) y marca cambios sin guardar. Cada acción (pintar/borrar, capas, selección/portapapeles, colisiones, NPC/carteles, inicio, tamaño, conexiones) llama a una operación pura de `src/editor/mapOps.ts` y valida el proyecto candidato con `validateProject` antes de adoptarlo; si la operación dejaría el proyecto inválido se rechaza con un mensaje y el borrador no cambia.
3. El lienzo se dibuja con Canvas 2D: composición de todas las capas (o solo la activa con "Aislar capa"), cuadrícula, zoom 12–40 px/casilla, superposición de tiles sólidos, marcadores de inicio/NPC/cartel, flechas de conexiones y rectángulo de selección. Los tiles se dibujan desde la imagen del tileset resuelta por la biblioteca (con el ajuste de tileset aplicado); si falta la imagen se usa un color e índice de respaldo.
4. "Guardar" valida, persiste el proyecto base en IndexedDB (`projects`), lo convierte en el proyecto vigente con los ajustes aplicados, borra la partida guardada y remonta Phaser en segundo plano. "Probar mapa" hace lo mismo y además cambia a la pestaña Jugar montando la escena con `startMapId` en el mapa seleccionado. "Descartar" recarga el borrador desde el proyecto guardado.
5. En ejecución, `RpgScene.loadMap()` crea una capa de tilemap por cada capa del mapa (con colisiones en todas y límites físicos al tamaño del mapa). Al avanzar sobre la casilla de un borde con conexión en esa dirección, `travelThrough()` reconstruye capas, NPCs, colisionadores y límites del mapa destino, coloca al jugador en la casilla destino mirando en la dirección de salida y conserva flags y música. El snapshot guarda el `mapId` actual.
6. La vista de biblioteca sigue mostrando el proyecto efectivo (`baseProject` editado + overrides); aplicar o restaurar ajustes reinicia el juego conservando la posición e ignora los cambios sin guardar del editor (el borrador permanece en memoria).

## 16. Espacio de trabajo tipo Unity (Fase 4, D-016)

Estado: **base implementada (2026-12-16)** sin dependencias nuevas y sin cambiar los contratos de la lógica pura:
- **Escritorio (≥ 1024 px):** `.workspace` usa CSS Grid con paneles acoplados: **Jerarquía** a la izquierda (árbol de mapas; al tocar uno se abre en el editor), **Viewport** central (Jugar / Mapa / Biblioteca / Pixel), **Inspector** a la derecha (contexto del mapa activo, estado del juego o ajustes de biblioteca) y **Recursos y consola** abajo (recursos del proyecto con estado disponible/faltante y registro de mensajes con hora y tono).
- **Tablet/móvil en horizontal (600–1023 px):** layout compacto de tres columnas fluidas (`clamp`) + consola inferior, con barra superior reducida (sin marca) y botones Jerarquía / Inspector / Consola para plegar paneles y ampliar el Viewport; en poca altura (≤480 px) se reducen consola y controles, y en Jugar el marco va en dos columnas con la cruceta.
- **Teléfono en vertical (< 600 px):** dock inferior fijo con botones Jerarquía / Inspector / Consola que abre cada panel como cajón fijo con fondo atenuado; se cierra con ✕, tocando fuera o con Escape (y automáticamente al cambiar de vista). El viewport ocupa el área principal.
- **Integración:** `StudioApp` construye el shell y renderiza los paneles; `MapEditorView` expone `getContext()`, `selectMapById()` y la opción `onStateChange` para refrescar Inspector/Jerarquía sin acoplar el editor al shell; `LibraryView` admite `onLibraryChange` tras importar o eliminar recursos.
- **Editores:** el editor de pixel art (sección 17) ya expone su contexto al Inspector y registra avisos en la consola; los paneles específicos para sprites, animaciones, tilesets y audio (Fase 4 en curso), criaturas y eventos (Fases 5–6) quedan pendientes. El estado del layout (panel abierto) es preferencia de sesión de UI y no se persiste como dato de proyecto.


## 17. Flujo del editor de pixel art (Fase 4, D-017, D-018 y D-019)

1. **Lógica pura:** `src/editor/pixelOps.ts` define un buffer RGBA (`width`, `height`, `Uint8Array` de `width × height × 4`) y operaciones que lo mutan en su lugar: `drawBrushPoint`, `drawBrushLine`, `drawRect`, `floodFill`, `setPixel` con simetría, `getPixel`, `extractPalette`, `countOpaquePixels`, `parseHexColor`/`colorToHex`/`colorToCss`, además de selección/portapapeles (`normalizeCellRect`, `clampRect`, `cropBuffer`, `blitBuffer`, `clearRect`). `src/editor/pixelDocument.ts` añade el documento con capas (máx. 8): composición alfa, alta/duplicado/reorden/visibilidad/borrado de capas e instantáneas completas para deshacer/rehacer (límite 50 pasos y 24 MB, con una copia de la composición guardada como referencia de cambios). `src/editor/pngCodec.ts` codifica la composición como PNG RGBA de 8 bits con filtro 0 y bloques deflate almacenados (válido para cualquier navegador y para `inspectResourceFile`).
2. **Apertura e importación:** la pestaña **Pixel** arranca con un tileset nuevo de 64×32. El selector «Lienzo» permite crear un tileset 64×32, un spritesheet 48×64 o abrir cualquier PNG de la biblioteca con lado ≤ 512 px; «Importar PNG» abre un archivo local como borrador nuevo tras validarlo con `inspectResourceFile` y el límite de 512 px. Cualquier PNG de la biblioteca conserva su ID: los importados se actualizan con `updateImported` y los incluidos guardan una versión modificada con `updateBuiltin` (D-018); al guardar no se crea otro recurso. La imagen se carga con `Image` en un canvas auxiliar para extraer sus píxeles RGBA; los recursos incluidos son del mismo origen y los importados y las versiones modificadas usan blob URL propia, por lo que el canvas no queda contaminado.
3. **Dibujo, selección y capas:** `PixelEditorView` compone las capas visibles y pinta la composición sobre un canvas escalado por `zoom` con tablero de transparencia, cuadrícula, ejes de simetría y contorno discontinuo de la selección. Lápiz, borrador, línea, rectángulo y relleno actúan sobre la capa activa; el cuentagotas lee la composición. La herramienta **Selección** crea un rectángulo por arrastre y permite mover sus píxeles arrastrando dentro; la barra de selección ofrece Copiar, Cortar, Pegar, Borrar y Deseleccionar con un portapapeles interno. El panel **Capas** permite añadir (máx. 8), duplicar, subir/bajar, ocultar/mostrar y eliminar la capa activa. «Mover» desplaza el contenedor con scroll cuando el lienzo ampliado no cabe. El canvas usa `touch-action: none` y captura de puntero; `.px-canvas-scroll` se centra con margen automático para no recortar el borde superior/izquierdo.
4. **Guardado y exportación:** al guardar se aplana la composición visible, se codifica a PNG, se genera una miniatura 128×128 con canvas (`createImageThumbnailDataUrl`) y se llama a `LibraryService.importResource` (lienzo nuevo), `LibraryService.updateImported` (importado existente) o `LibraryService.updateBuiltin` (incluido existente, guardado como superposición con su mismo ID en IndexedDB). Antes de guardar, `StudioApp` comprueba con `slotShapeIncompatibility` que ninguna ranura del proyecto efectivo que usa el recurso quedaría incompatible. Si la operación tiene éxito, el editor pasa a editar el recurso guardado, la biblioteca se refresca, se registra el aviso en la consola y, si el recurso está en uso en el proyecto efectivo, se remonta Phaser con el snapshot actual. «Exportar PNG» descarga la composición visible como archivo sin tocar la biblioteca.
5. **Uso en el juego:** los ajustes de proyecto siguen siendo `ProjectOverrides` (D-013). Un recurso creado o actualizado se aplica desde el detalle de la biblioteca («Usar aquí» en la ranura correspondiente), lo que persiste el ajuste, recalcula el proyecto efectivo y reinicia el juego; un recurso incluido modificado sustituye automáticamente al original en cualquier proyecto que use su ID (D-018) y puede restaurarse con «Restaurar versión original». El detalle de la biblioteca ofrece «Abrir en editor de pixel art» para volver al editor con ese PNG.
6. **Límites actuales:** sin tamaños personalizados en la UI, transformación/volteo de selección, selección por color, opacidad por capa ni persistencia de capas (se aplanan al guardar/exportar y el historial y el lienzo actual no se persisten entre recargas); solo se editan PNG de hasta 512 px por lado. Las versiones modificadas de incluidos viven en el IndexedDB del navegador y se restauran desde el detalle del recurso.

## 18. Flujo del editor de sprites (Fase 4, D-020 y D-021)

1. **Lógica pura:** `src/editor/spriteOps.ts` trabaja con una rejilla `SpriteGrid { frameWidth, frameHeight, columns, rows }` para cualquier hoja (máx. 128 fotogramas): `gridForSize`, `gridProblem`, `suggestFrameSize`/`suggestGridForSize` (tamaños habituales 16, 8, 32… y si no, mayor divisor común; la hoja entera como último recurso), `frameRectInGrid`, `frameAtCellInGrid`, `frameLabelInGrid`, `extractFrameInGrid`, `writeFrameInGrid`, `clearFrameInGrid`, `copyFrameInGrid`, `flipFrameHorizontalInGrid`, `flipFrameVerticalInGrid`, `rowFrameIndices`, `frameOpaquePixelsInGrid`, `isCharacterGrid`, `sheetMatchesGrid` y `gridLabel`. La hoja de personaje 48×64 es `CHARACTER_SHEET_GRID` (3×4 fotogramas de 16×16; filas `down`, `left`, `right`, `up`) y conserva sus funciones específicas (`frameRect`, `extractFrame`, `directionForFrame`, `frameAtStep`, etc.). `floodFill` de `pixelOps.ts` acepta un rectángulo de límites opcional.
2. **Vista y modo:** `PixelEditorView` recibe `mode: 'pixel' | 'sprite'`; `StudioApp` monta una segunda instancia en la pestaña **Sprite**. En modo sprite el selector lista todos los PNG de la biblioteca, «Importar PNG» acepta cualquier PNG de hasta 512 px por lado, la categoría queda fijada en Personajes y las herramientas, capas, selección, historial, PNG y guardado del editor se reutilizan sin duplicarlos. Al abrir una hoja se elige la rejilla inicial (16×16 para 48×64, la sugerida o la hoja entera como un fotograma); se puede cambiar con los campos «Ancho»/«Alto» y «Aplicar rejilla» sin modificar los píxeles.
3. **Selección y edición del fotograma activo:** el lienzo dibuja la rejilla, atenúa el resto y resalta el activo. Con las herramientas de dibujo, relleno, formas y cuentagotas, tocar otro fotograma lo selecciona; los trazos, figuras, relleno y simetría quedan confinados a las casillas del fotograma activo (se extrae, se dibuja y se reescribe). La herramienta Selección y el portapapeles actúan sobre la hoja completa. El panel «Fotogramas» muestra botones con miniatura: agrupados por dirección en hojas 48×64 y en una cuadrícula desplazable de «Fotograma N» en las demás, con acciones con deshacer sobre el activo: voltear ↔, voltear ↕, copiar, pegar (si el tamaño coincide; reemplaza el fotograma incluida la transparencia) y vaciar.
4. **Vista previa:** un canvas de 96×96 reproduce a ≈6 fps con la composición de capas visibles y botón Reproducir/Pausar. En hojas 48×64 recorre la animación de caminar de la dirección elegida (Abajo/Izquierda/Derecha/Arriba; en pausa muestra el reposo) y al elegir un fotograma la dirección pasa a ser la suya. En las demás hojas reproduce la fila del fotograma activo (en pausa muestra el activo). La imagen se escala manteniendo la proporción y se detiene al salir de la pestaña.
5. **Biblioteca y guardado:** el detalle de Biblioteca muestra «Abrir en editor de sprites» y «Abrir en editor de pixel art» para cualquier PNG. Guardar aplana las capas visibles, codifica el PNG con el tamaño original de la hoja y actualiza el mismo recurso (nuevo, importado o incluido modificado) con la validación de ranuras existente (solo 48×64 es compatible con el sprite del protagonista); el Inspector muestra fotograma activo, rejilla y vista previa.
6. **Límites actuales:** sin cambio de dimensiones del lienzo ni de número de fotogramas, sin reordenar/insertar fotogramas, sin umbral de transparencia, sin línea de tiempo ni onion skin (pertenecen a los editores de sprites y animaciones de 7.2/7.3). La rejilla no se guarda como metadato: al reabrir una hoja se vuelve a sugerir. Las hojas de más de 512 px por lado no se pueden abrir. La vista previa, la edición táctil y el selector de archivos se verifican manualmente en el móvil.

## 19. Flujo del editor de tilesets (Fase 4, D-022)

1. **Lógica pura reutilizada:** el editor de tilesets usa las operaciones genéricas de rejilla de `src/editor/spriteOps.ts` (`SpriteGrid`, `gridForSize`, `gridProblem`, `suggestGridForSize`, `frameRectInGrid`, `frameAtCellInGrid`, `extractFrameInGrid`, `writeFrameInGrid`, `clearFrameInGrid`, `copyFrameInGrid`, `flipFrameHorizontalInGrid`, `flipFrameVerticalInGrid`) y `gridLabelWithUnit(grid, 'tiles')` para etiquetar la rejilla en tiles. No hay lógica de tiles duplicada.
2. **Vista y modo:** `PixelEditorView` admite `mode: 'pixel' | 'sprite' | 'tileset'`; `StudioApp` monta una tercera instancia en la pestaña **Tileset** (`tileset-view`). En modo tileset arranca con un tileset nuevo 64×32, el selector «Tileset» lista todos los PNG de la biblioteca, «Importar PNG» acepta cualquier PNG local de hasta 512 px por lado y la categoría queda fijada en Tilesets. Al abrir se elige la rejilla inicial (16×16 en 64×32, la sugerida o la hoja entera como un tile) y se ajusta con «Ancho»/«Alto» y «Aplicar rejilla» sin tocar los píxeles.
3. **Edición por tile:** el panel «Tiles» muestra el tile activo y una cuadrícula desplazable de botones «Tile N» con miniatura. Tocar otro tile en el lienzo o en la lista lo selecciona; trazos, figuras, relleno y simetría quedan confinados al tile activo (extraer, dibujar y reescribir) y las acciones voltear ↔/↕, copiar, pegar (si coincide el tamaño) y vaciar actúan sobre él con deshacer. La selección y las capas actúan sobre la hoja completa.
4. **Vista previa:** un canvas de 96×96 repite el tile activo en mosaico con un patrón `repeat` sobre el tablero de transparencia para comprobar cómo se ve al repetirse en un mapa; sin dirección, animación ni botón Reproducir.
5. **Biblioteca, guardado y uso:** el detalle de Biblioteca muestra «Abrir en editor de tilesets» para cualquier PNG. Guardar aplana las capas visibles, codifica el PNG con el tamaño original y actualiza el mismo recurso (nuevo, importado o incluido modificado) con la validación de ranuras existente (solo un tileset 64×32 es compatible con la ranura del mapa). El Inspector muestra tile activo, rejilla y modo «Editor de tilesets»; el editor de mapas y Phaser recogen la versión guardada.
6. **Límites actuales:** sin agrupar tiles, autotiles, bordes/esquinas, terrenos, variantes, escena de prueba con varios tiles ni persistencia de la rejilla o metadatos de tiles; los tilesets de más de 512 px por lado no se pueden abrir. Las colisiones por tile siguen editándose en la paleta del editor de mapas. La verificación táctil y visual se hace manualmente en el móvil.

## 20. Flujo del editor de animaciones (Fase 4, D-024)

1. **Lógica pura:** `src/editor/animationOps.ts` valida (`animationProblem`) y opera sobre `AnimationDef`: alta/edición/duplicado/eliminación de animaciones, línea de tiempo (`addAnimationFrame`, `removeAnimationFrame`, `moveAnimationFrame`, `setAnimationFrameAt`, `replaceAnimation`), cuatro direcciones de caminar (`createWalkDirectionAnimations`, `animationKeyPrefix`, `directionSiblingsForAnimation`), tira exportable (`composeAnimationStrip`) y metadatos (`animationMetadata`).
2. **Borrador compartido:** las animaciones viven en el borrador de `MapEditorView`; el editor de animaciones llama a `applyAnimations`/`applyPlayerWalkAnimations`, que pasan por la validación del proyecto, añaden a `resources` los spritesheets nuevos y entran en el historial D-023. Se persisten con «Guardar»/«Probar mapa» del editor de mapas.
3. **Vista:** la pestaña **Animación** (`AnimationEditorView`) muestra la lista de animaciones, el formulario de propiedades (clave, spritesheet, rejilla de la hoja ajustable, velocidad, bucle o repeticiones) y acciones de duplicar, eliminar, crear las cuatro direcciones de caminar, asignarlas al protagonista y exportar PNG/JSON.
4. **Línea de tiempo y hoja:** botones con miniatura por fotograma (activo, mover izquierda/derecha, quitar) y selector de fotogramas de la hoja para añadir o reemplazar el activo. La rejilla de la hoja se deduce con `suggestGridForSize` y se ajusta en la sesión; no se persiste.
5. **Vista previa y exportación:** canvas 128×128 con reproducción a la velocidad configurada, onion skin opcional y respeto de bucle/repeticiones. Exporta una tira PNG horizontal de los fotogramas y un JSON con formato propio de metadatos de animación. El Inspector muestra el contexto de la animación seleccionada.
6. **Límites actuales:** sin importar animaciones desde JSON, sin umbral de transparencia ni persistencia de la rejilla por recurso; solo se previsualizan hojas PNG de la biblioteca.

## 21. Flujo del editor de audio (Fase 4, D-025)

1. **Lógica pura:** `src/editor/audioOps.ts` codifica WAV PCM 16 bits (`encodeWavPcm16`), recorta y escala muestras (`trimAudioSamples`, `scaleAudioSamples`), calcula la envolvente de picos (`peakEnvelope`) y utilidades de duración/selección.
2. **Carga y reproducción:** `AudioEditorView` toma la lista de audios de la biblioteca, pide los bytes con `fetch(item.previewUrl)`, los decodifica con Web Audio `decodeAudioData` y los reproduce por selección con `AudioBufferSourceNode` + `GainNode`.
3. **Recorte y guardado:** «Guardar recorte como WAV nuevo» recorta las muestras decodificadas, aplica la ganancia, valida los límites (≤120 s y ≤24 MB), codifica WAV y lo importa en la biblioteca mediante `LibraryService.importResource` (categoría audio, deduplicación por SHA-256, refresco de la vista de Biblioteca). El recurso original no se modifica.
4. **Importación local:** el botón «Importar audio local…» valida el archivo con `inspectResourceFile` (WAV/MP3/OGG/M4A/FLAC ≤24 MB) y lo importa con el mismo flujo.
5. **Música por mapa:** `ProjectMap.musicResourceId` (opcional) se edita desde el editor de audio con `MapEditorView.applyMapMusic`, entra en el historial D-023 y se valida en `validateProject` (debe ser audio declarado). `RpgScene` elige la música del mapa o la global y la sincroniza al viajar entre mapas.
6. **Límites actuales:** sin fundidos, normalización, edición multipaso ni volumen de música editable en el editor; no se persiste el recorte junto al recurso original.

## 22. Flujo del paquete portable de proyecto (Fase 4, D-026)

1. **Formato puro:** `src/library/projectBundle.ts` define el paquete JSON `pokemon-rpg-studio-project-bundle` v1 (`project`, `overrides`, `resources[]` con `dataBase64`), con codificación/decodificación base64 propia y límites (256 recursos, 64 MB totales, 2 MB por PNG, 24 MB por audio).
2. **Exportación:** `StudioApp.exportProjectBundle` toma el borrador del editor de mapas, los ajustes de la biblioteca y los IDs de recursos necesarios (`collectProjectResourceIds` + ajustes, incluida la música propia de mapa); `LibraryService.exportBundleResources` aporta los registros guardados con sus bytes; se omiten los incluidos sin modificar y se descarga `proyecto-<slug>.json`. La barra «Proyecto portable» de la Biblioteca inicia la descarga.
3. **Validación de importación:** `parseProjectBundle` comprueba todo el contenido como no confiable (formato, versión, tipos, base64, tamaños, `inspectResourceFile`, coherencia formato/categoría, dimensiones, miniatura, IDs únicos, ajustes compatibles con `slotShapeIncompatibility` y `validateProject` con los recursos base + los del paquete). Cualquier error bloquea la importación.
4. **Aplicación:** `LibraryService.restoreBundleResources` verifica el SHA-256 real de cada archivo, guarda los registros conservando su ID (los incluidos modificados vuelven a `builtinOverrides`) y recarga la biblioteca; `setOverride` persiste los ajustes; `ProjectStore.save` guarda el proyecto; `StudioApp` actualiza `baseProject`/`project`, recarga el borrador (`MapEditorView.reloadBaseProject`), sincroniza animación/audio, refresca la Biblioteca y reinicia el juego.
5. **Límites actuales:** no se exportan recursos no usados ni favoritos, no hay compresión ZIP ni vista previa del contenido antes de sustituir el proyecto; el archivo de importación se limita a 100 MB.


## 23. Bucle RPG jugable y guardado v2 (Fase 5, D-027 y D-028)

1. **Datos del proyecto (formato v3):** `src/projects/model.ts` añade `creatureTypes`, `moves`, `creatures`, `items`, `shops`, `quests`, `economy` y `ProjectMap.encounters?`, además de `MapNpc.shopId?`. `validateProject` valida referencias cruzadas, rangos, IDs únicos, learnsets, evoluciones sin ciclos, encuentros (nivel mínimo ≤ máximo, peso > 0, criatura existente), tiendas, misiones, economía y `shopId` contra `shops`. `migrateProject` migra v1 → v2 → v3 (los proyectos v2 reciben colecciones RPG vacías, economía por defecto y pierden `shopId` desconocidos).
2. **Lógica pura (`src/rpg/`):** `creatureLogic.ts` (instancias, estadísticas por nivel, curvas fast/medium/slow, experiencia, movimientos aprendidos hasta 4, evolución, eficacia de tipos, captura, encuentros ponderados y `isEncounterTile`), `inventory.ts` (mochila, objetos, dinero, uso de objetos), `quests.ts` (objetivos y recompensas), `breeding.ts` (grupos huevo, huevo, eclosión) y `gameState.ts` (equipo ≤6 + caja, activo, mochila, misiones, mapas visitados, huevos y acciones compuestas: captura, uso de objeto, cría, compra). Sin DOM ni Phaser.
3. **Escena (`src/engine/scenes/RpgScene.ts`):** conserva `rpgState` (lo toma del guardado si tiene equipo o crea la partida inicial con la primera criatura del proyecto a nivel 5, dinero inicial, 5 esferas y 3 objetos de curación); al entrar o viajar a un mapa registra la visita (`enterMap` → `recordMapVisit`); al hablar con un NPC registra la charla y, si tiene tienda, emite `rpg:shop`; al caminar sobre zona de encuentro tira 20 % y abre un encuentro; al caminar con huevos acumula píxeles y avanza pasos de eclosión. Mientras hay un encuentro, un modal abierto o la entrada desactivada, el jugador no se mueve.
4. **Eventos y acciones:** `src/engine/events.ts` añade `rpg:state`, `rpg:encounter` y `rpg:shop`. `RpgGameHandle` expone `getRpgState`, `throwCapture`, `fleeEncounter`, `useItem`, `setActivePartyMember`, `createBreedingEgg`, `buyShopItem` y `setModalOpen`; la UI llama a estas acciones y se redibuja con `rpg:state`.
5. **Interfaz (`src/app/StudioApp.ts`):** barra RPG sobre los controles táctiles con criatura activa, PS, nivel, tipos, dinero, huevos y misiones, y botones Equipo, Mochila, Misiones y Crianza; superposiciones dentro del marco del juego para encuentro salvaje, panel de equipo/mochila/misiones/crianza y tienda; estilos `.rpg-*`. `StudioApp` no importa Phaser.
6. **Guardado v2 (`src/storage/saveCodec.ts`):** `SAVE_FORMAT_VERSION = 2`; el guardado incluye `rpg` validado de forma estricta (equipo ≤6, caja ≤600, UIDs únicos, niveles 1–100, estadísticas coherentes, PS ≤ máx., movimientos ≤4 válidos y únicos, `activeIndex` válido, dinero y cantidades en rango, misiones, mapas visitados y huevos ≤3). `migrateSave` acepta v1 (lo migra con estado RPG vacío que la escena completa con la partida inicial) y v2.

## 24. Editor de datos RPG y tienda en NPC (Fase 5, D-029)

1. **Operaciones puras (`src/editor/rpgOps.ts`):** normalización/unicidad de IDs (`normalizeRpgId`, `uniqueRpgId`), constructores vacíos y `save*`/`delete*` para tipos, movimientos, objetos, tiendas, misiones, economía y encuentros por mapa. Cada guardado valida el proyecto candidato con `validateProject` y los recursos conocidos; cada borrado comprueba usos (tipos usados por movimientos/criaturas, movimientos por learnsets, objetos por tiendas/misiones, tiendas por NPCs). Guardar un objeto con sprite declara el recurso en `resources`; guardar encuentros vacíos elimina `encounters`.
2. **Vista (`src/app/RpgDataEditorView.ts`):** pestaña **Datos RPG** con sub-pestañas Tipos, Movimientos, Objetos, Tiendas, Misiones, Economía y Encuentros. Trabaja sobre el borrador de `MapEditorView` mediante `applyProjectCandidate` (historial Deshacer/Rehacer y guardado desde Mapa); lista + formulario, borradores con ID inmutable al editar, confirmaciones al eliminar, editor de objetivos/recompensas de misión y filas de encuentros por mapa. El Inspector muestra sección y resumen.
3. **NPC con tienda:** el formulario de NPC de `MapEditorView` añade el selector «Tienda que abre al hablar» (opción «Sin tienda»); `addNpcToMap`/`updateNpcInMap` validan que la tienda exista (`La tienda seleccionada no existe.`). El proyecto de ejemplo incluye `npc-tendera` («Tendera Marta», casilla 12,6, mirando a la izquierda) con `shopId: 'tienda-pueblo'`.


## 25. Combate, eventos y scripts controlados (Fase 6, D-030)

1. **Datos del proyecto (formato v4):** `src/projects/model.ts` añade `abilities` (`type-boost`, `status-immunity`, `pinch-boost`), `battles` (`BattleDef`: `single`/`double`, 1–6 enemigos, recompensa y textos), `scripts` (`ScriptDef`), `ProjectMap.events?` (`MapEventDef`) y campos opcionales `MoveDef.category`, `MoveDef.status` y `CreatureDef.abilityId`. `validateProject` valida habilidades, coherencia de categoría/estado, referencias de combates/scripts/eventos (misiones, objetos, mapas, tiles, animaciones, audio), límites (64 eventos por mapa, 8 condiciones, 32 acciones, 1–6 rivales, doble ≥2) y parsea cada script con `parseScript`. `migrateProject` encadena v1 → v2 → v3 → v4.
2. **Motor de combate puro (`src/combat/`):** `battle.ts` mantiene todo el estado (equipos, activos, PS, PP, estados, habilidad, captura y huida) con RNG inyectable; resuelve turnos con orden por velocidad, precisión, daño físico/especial, STAB ×1.5, eficacia de tipos, crítico 1/16 ×1.5, variación 0.85–1, PP y Forcejeo, cambios, reemplazo automático, daño residual de estados, objetos de curación, captura solo en salvajes con `catchChance`, huida en salvajes y habilidades (`type-boost`, `status-immunity`, `pinch-boost`). `ai.ts` elige acciones enemigas por daño esperado con variedad (20 %). `battleFlow.ts` orquesta inicio salvaje/entrenador, valida y ejecuta órdenes del jugador (`PlayerBattleCommand`), descuenta objetos, sincroniza PS/PP con el equipo, reparte XP/dinero, añade capturas al equipo/caja y registra misiones, y recupera el equipo tras derrota.
3. **Eventos y scripts (`src/events/`):** `scriptParser.ts` implementa el DSL controlado (`say`, `speaker`, `give-item`, `money`, `set`, `add`, `battle`, `sound`, `animation`, `teleport`, `run-script`, `if`/`else`/`endif` con `has-item`, `quest-completed`, `var-equals` y `not`) con límites (80 líneas, 12k caracteres, anidamiento 8, 100 acciones, texto 200) y sin `eval` ni APIs del navegador. `eventEngine.ts` evalúa condiciones, disparadores (`interact`, `enter-tile`, `map-start`), `once` mediante `completedEvents` (`mapId:eventId`) y ejecuta acciones devolviendo diálogos, sonidos, animaciones, teletransporte, combate, mensajes y errores; las acciones tras un teletransporte o combate no se ejecutan.
4. **Estado y guardado v3 (`src/rpg/gameState.ts`, `src/storage/saveCodec.ts`):** `RpgState` añade `variables` (≤100, patrón `^[a-z][a-z0-9_-]{0,31}$`, ±1.000.000) y `completedEvents` (≤1000 claves únicas ≤120 caracteres); `SAVE_FORMAT_VERSION = 3` con migración v1/v2 → v3.
5. **Motor y escena (`src/engine/`):** `events.ts` sustituye `rpg:encounter` por `rpg:battle`; `RpgGameHandle` expone `submitBattleTurn` y `closeBattle`. `RpgScene` inicia combate salvaje al pisar hierba, ejecuta eventos `map-start` al entrar/viajar/teletransportar, `enter-tile` al cambiar de casilla e `interact` antes de NPC/carteles; aplica efectos (diálogos bloqueantes, objetos/dinero/variables, sonido, animación con sprites de animación, teletransporte con carga de mapa y combate de entrenador). Un combate activo bloquea movimiento e interacción y no se puede guardar hasta terminarlo.
6. **Interfaz y editores (`src/app/`):** `StudioApp` muestra la superposición de combate (rivales, activos, PS, estados, movimientos con PP, cambio, curación, captura, huida, selección de órdenes en dobles, registro y Continuar) y la pestaña **Eventos** con sub-pestañas Eventos/Combates/Scripts; `RpgDataEditorView` añade **Habilidades** y campos de categoría/estado de movimiento; `CreatureEditorView` añade selector de habilidad. Operaciones puras en `src/editor/eventOps.ts` con validación y guardas de uso, estilos `.rpg-battle-*` y `.ev-*`.
7. **Límites actuales:** los scripts no acceden a APIs del navegador por diseño; no hay animaciones de sprites en combate ni acciones de evento como mover personajes (fases futuras); un diálogo previo a un combate dentro del mismo evento se muestra como aviso no bloqueante.
