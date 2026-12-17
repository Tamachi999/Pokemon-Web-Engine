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
- recursos base incluidos;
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

## 11. Estructura implementada (Fases 1–3)

```text
src/
├── main.ts                 punto de entrada: monta la app
├── app/
│   ├── StudioApp.ts        shell DOM, pestañas Jugar/Mapa/Biblioteca, guardado, proyecto, ajustes y montaje del juego; no importa Phaser directamente
│   ├── MapEditorView.ts    editor de mapas (canvas 2D, paleta, capas, entidades, conexiones); solo DOM/Canvas
│   ├── LibraryView.ts      UI de biblioteca (lista, filtros, favoritos, detalle, importación); solo DOM
│   ├── thumbnails.ts       miniaturas 128×128 con canvas 2D para PNG importados
│   └── styles.css
├── editor/
│   └── mapOps.ts           operaciones puras e inmutables del editor de mapas + límites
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
│   └── libraryService.ts   alta/baja de importados, duplicados, overrides y respaldo en memoria
├── projects/
│   ├── model.ts            modelo versionado (formato v2, independiente de Phaser)
│   ├── validate.ts         validación estricta, recursos conocidos y migración v1 -> v2
│   ├── projectStore.ts     contrato ProjectStore y MemoryProjectStore
│   ├── sampleProject.ts    proyecto "starter-pradera" (mapa ASCII 20x15)
│   ├── resources.ts        IDs de recursos necesarios para ejecutar un proyecto
│   └── overrides.ts        ajustes de proyecto (música, sprite, tileset) y compatibilidad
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
- **Escritorio (≥ 1024 px):** `.workspace` usa CSS Grid con paneles acoplados: **Jerarquía** a la izquierda (árbol de mapas; al tocar uno se abre en el editor), **Viewport** central (Jugar / Mapa / Biblioteca), **Inspector** a la derecha (contexto del mapa activo, estado del juego o ajustes de biblioteca) y **Recursos y consola** abajo (recursos del proyecto con estado disponible/faltante y registro de mensajes con hora y tono).
- **Tablet/móvil en horizontal (600–1023 px):** layout compacto de tres columnas fluidas (`clamp`) + consola inferior, con barra superior reducida (sin marca) y botones Jerarquía / Inspector / Consola para plegar paneles y ampliar el Viewport; en poca altura (≤480 px) se reducen consola y controles, y en Jugar el marco va en dos columnas con la cruceta.
- **Teléfono en vertical (< 600 px):** dock inferior fijo con botones Jerarquía / Inspector / Consola que abre cada panel como cajón fijo con fondo atenuado; se cierra con ✕, tocando fuera o con Escape (y automáticamente al cambiar de vista). El viewport ocupa el área principal.
- **Integración:** `StudioApp` construye el shell y renderiza los paneles; `MapEditorView` expone `getContext()`, `selectMapById()` y la opción `onStateChange` para refrescar Inspector/Jerarquía sin acoplar el editor al shell; `LibraryView` admite `onLibraryChange` tras importar o eliminar recursos.
- **Pendiente de fases posteriores:** paneles específicos para los editores de pixel art, sprites, animaciones, tilesets y audio (Fase 4 en curso), criaturas y eventos (Fases 5–6). Los paneles actuales son funcionales con los datos existentes; el estado del layout (panel abierto) es preferencia de sesión de UI y no se persiste como dato de proyecto.
