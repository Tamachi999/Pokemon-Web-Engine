# Pokémon RPG Studio

Entorno web de desarrollo de videojuegos RPG 2D, basado en Phaser 4 y orientado a juegos de captura, exploración y combate de criaturas.

## Estado

- **Fase 0 — Investigación y preparación:** completada.
- **Fase 1 — Núcleo funcional:** implementada (prototipo jugable). Pendiente de confirmación visual en navegador real; ver `docs/DEVELOPMENT_LOG.md`.
- **Fase 2 — Biblioteca:** implementada (búsqueda, filtros, miniaturas, carga bajo demanda, importación de PNG y audio con metadatos, uso de recursos en el proyecto). Pendiente de comprobación manual en el móvil; ver `docs/TESTING.md`.
- **Fase 3 — Editor de mapas:** implementada (cuadrícula y zoom, capas, pintar/borrar, selección y copiar/pegar, colisiones, NPC/carteles/inicio, conexiones entre mapas, guardado en IndexedDB y vista previa con Phaser). Pendiente de comprobación manual en el móvil; ver `docs/TESTING.md`.
- **Fase 4 — Editores gráficos y audio:** implementada (verificación manual pendiente). Implementados el espacio de trabajo tipo Unity base, el editor de pixel art (herramientas, selección, capas, importación/exportación PNG, guardado sobre el mismo recurso), el editor de sprites con rejilla configurable (hojas de hasta 512×512 px, rejilla de fotogramas ajustable, edición confinada al fotograma activo, voltear/copiar/pegar/vaciar, vista previa de caminar por dirección en hojas 48×64 o de la fila activa en otras hojas y guardado en el mismo recurso) el editor de tilesets (tilesets de hasta 512×512 px, rejilla de tiles ajustable, tile activo confinado, voltear/copiar/pegar/vaciar, vista previa en mosaico y guardado en el mismo recurso) el editor de animaciones (línea de tiempo, onion skin, velocidad, repetición, cuatro direcciones de caminar, asignación al protagonista y exportación de tira PNG + metadatos JSON) el editor de audio (forma de onda, reproducción con volumen, recorte y guardado como WAV nuevo, importación local y música propia por mapa) y la importación/exportación de proyectos portables (proyecto + ajustes + recursos importados/modificados, con validación completa), además de deshacer/rehacer en el editor de mapas; faltan el cambio de dimensiones/número de fotogramas, las hojas de más de 512 px, agrupar tiles/autotiles/bordes/terrenos y extras como fundidos o compresión ZIP. Pendiente de verificación manual en móvil; ver `docs/TESTING.md`.
- **Fase 5 — Sistemas RPG:** implementada (verificación manual pendiente). Proyecto en formato v3 con tipos, movimientos, criaturas originales, objetos, tiendas, misiones, economía y encuentros; pestaña **Criaturas**, pestaña **Datos RPG** y bucle jugable con encuentros en la hierba, captura, equipo/caja, mochila, uso de objetos, experiencia, subida de nivel, evolución, misiones con recompensas, crianza y eclosión por pasos, tienda abierta por la tendera Marta y guardado v2 (migra guardados v1). El combate completo queda para la Fase 6. Pendiente de verificación manual en móvil; ver `docs/TESTING.md`.
- **Fase 6 — Combate y eventos:** implementada (verificación manual pendiente). Proyecto en formato v4 y guardado v3 (migra v1/v2) con habilidades, estados, combates individuales/dobles, scripts controlados y eventos por mapa; combate por turnos con movimientos, PP, tipos, STAB, críticos, objetos, cambio de criatura, captura solo en salvajes, huida, IA enemiga, experiencia/dinero y recuperación tras derrota; pestaña **Eventos** (eventos por mapa, combates y scripts) y sección **Habilidades** en **Datos RPG**. Los encuentros salvajes ahora inician un combate real. Pendiente de verificación manual en móvil; ver `docs/TESTING.md`.

Incluye: aplicación web oscura, Phaser 4.3.0 integrado, mapa de tiles 20x15, personaje animado en cuatro direcciones, movimiento con WASD/flechas, colisiones, cámara con seguimiento, NPC interactivo (Guía Bruno), cartel, música en bucle, efectos de sonido y guardado local versionado.

El **Editor de mapas** (pestaña **Mapa**) permite crear y editar mapas visualmente sobre un lienzo táctil: cuadrícula con zoom, capas, pincel/borrador de tiles, selección con copiar/pegar, edición de tiles sólidos del tileset, NPC y carteles con diálogo, aparición del jugador, conexiones entre mapas (borde de salida, mapa y casilla de destino) y mapas nuevos con tamaño configurable. El proyecto editado se guarda en IndexedDB (formato v4 con migración desde v1/v2/v3; respaldo en memoria si IndexedDB no está disponible) y al recargar se reabre el último proyecto guardado. **Guardar** aplica el proyecto al juego (reiniciando la partida guardada) y **Probar mapa** lo guarda y abre Phaser en el mapa seleccionado. El motor ejecuta todas las capas del mapa con colisiones y permite cruzar conexiones caminando hacia el borde correspondiente.

La **Biblioteca** (pestaña superior) permite explorar los recursos incluidos con miniaturas, buscar y filtrar por categoría, etiqueta o favoritos, previsualizar imágenes/audio bajo demanda e importar archivos propios PNG (≤ 1024×1024 px y 2 MB; spritesheets 48×64 y tilesets 64×32 son usables en el juego) o audio WAV, MP3, OGG/Opus, M4A o FLAC (≤ 120 s y 24 MB), con detección de duplicados por SHA-256. Los recursos importados se guardan en IndexedDB en el propio navegador (con respaldo en memoria si no está disponible) y pueden aplicarse al proyecto como música, sprite del protagonista o tileset del mapa; "Restaurar proyecto original" elimina esos ajustes.

El **editor de pixel art** (pestaña **Pixel**) permite crear un tileset 64×32 o un spritesheet 48×64, o abrir cualquier PNG de la biblioteca de hasta 512 px por lado y editarlo en su mismo recurso. Incluye lápiz, pincel de 1–4 px, borrador, relleno, cuentagotas, línea, rectángulo, paleta y selector de color, cuadrícula, zoom con herramienta Mover, simetría horizontal/vertical, deshacer/rehacer, **selección rectangular** con copiar/cortar/pegar/mover/borrar y **capas** (hasta 8: añadir, duplicar, reordenar, ocultar y eliminar; se aplanan al guardar). También permite **importar un PNG** local como lienzo nuevo y **exportar el lienzo a PNG**. Al guardar, un lienzo nuevo se añade a la biblioteca y un recurso existente (importado o incluido) se actualiza conservando su ID: los incluidos se guardan como versión modificada en el navegador y pueden restaurarse desde su detalle con «Restaurar versión original». Después el recurso se aplica al juego desde el detalle de la biblioteca. El detalle de cualquier PNG de la biblioteca tiene el botón «Abrir en editor de pixel art».

El **editor de tilesets** (pestaña **Tileset**) trabaja con tilesets PNG de hasta 512×512 px, incluido el tileset incluido de 64×32 (4×2 tiles de 16×16). Al abrir elige una rejilla inicial (16×16 en 64×32) y permite cambiarla con «Ancho»/«Alto» del tile y «Aplicar rejilla» (máximo 128 tiles). Muestra la cuadrícula de tiles, permite elegir el tile activo tocándolo en la lista o en el lienzo y editar solo ese tile con las mismas herramientas (los trazos, figuras y el relleno quedan confinados al tile activo; la selección y las capas siguen actuando sobre la hoja completa). Incluye voltear ↔/↕, copiar, pegar y vaciar el tile, una **vista previa en mosaico** del tile activo repetido, importación/exportación PNG y guardado en el mismo recurso; los tilesets de 64×32 se aplican al mapa desde la Biblioteca. El detalle de la biblioteca ofrece «Abrir en editor de tilesets» para cualquier PNG.

La **Biblioteca** incluye una barra «Proyecto portable» para **exportar el proyecto** a un archivo JSON (proyecto, ajustes de ranuras y recursos importados o modificados que usa, codificados en base64) e **importarlo** después en este u otro navegador: el archivo se valida por completo antes de aplicarse, se verifica el SHA-256 de cada recurso, se conservan los IDs y se sustituye el proyecto guardado reiniciando el juego. No se exportan recursos no usados ni favoritos.

El **editor de audio** (pestaña **Audio**) elige audios de la biblioteca (WAV/MP3/OGG/M4A/FLAC), permite importar audio local, muestra la forma de onda con selección de inicio y fin, reproduce la selección con volumen (0–200 %) mediante Web Audio, guarda el recorte (con la ganancia aplicada) como un recurso WAV nuevo en la biblioteca y asigna música propia al mapa abierto (o vuelve a la música global). El recorte se limita a 24 MB de WAV y 120 s, igual que la importación de la biblioteca.

El **editor de animaciones** (pestaña **Animación**) edita las animaciones del proyecto junto al borrador del editor de mapas: lista de animaciones, alta/duplicado/eliminación, clave, spritesheet, rejilla de la hoja ajustable, velocidad (1–60 fps), bucle infinito o repeticiones, línea de tiempo con miniaturas para añadir/reemplazar/mover/quitar fotogramas, vista previa con onion skin, creación de las cuatro direcciones de caminar (`<prefijo>-walk-down/left/right/up`), asignación como caminar del protagonista y exportación de la animación como tira PNG y metadatos JSON. Los cambios entran en el historial de Deshacer/Rehacer y se guardan con el proyecto.

El **editor de sprites** (pestaña **Sprite**) trabaja con cualquier spritesheet PNG de hasta 512×512 px (incluidos los importados desde el dispositivo). Al abrir una hoja elige una rejilla inicial (16×16 si encaja; la hoja 48×64 del protagonista usa 3×4 fotogramas de 16×16 para abajo, izquierda, derecha y arriba) y permite cambiarla con los campos «Ancho»/«Alto» del fotograma y «Aplicar rejilla» (máximo 128 fotogramas). Muestra la rejilla de fotogramas, permite elegir el fotograma activo tocándolo en la lista o en el lienzo y editar solo ese fotograma con las mismas herramientas (los trazos, figuras y el relleno quedan confinados al fotograma activo; la selección y las capas siguen actuando sobre la hoja completa). Incluye voltear ↔/↕, copiar, pegar y vaciar el fotograma, una **vista previa** en bucle (animación de caminar por dirección en hojas 48×64 o fotogramas de la fila activa en otras hojas), importación/exportación PNG y guardado en el mismo recurso. El detalle de la biblioteca ofrece «Abrir en editor de sprites» para cualquier PNG.

El **editor de criaturas** (pestaña **Criaturas**) edita el catálogo de criaturas originales del proyecto sobre el borrador: lista, alta, duplicado y eliminación (bloqueada si está en uso), ID inmutable al editar, 1–2 tipos, estadísticas base, tasa de captura, experiencia base, curva de crecimiento, rareza, hábitat, learnset por nivel, evoluciones, grupos huevo y ciclos de eclosión, sprite/sonido opcionales de la biblioteca y vista previa.

La pestaña **Datos RPG** edita el resto de datos del bucle RPG en ocho secciones: **Tipos** (relaciones fuerte/débil), **Habilidades** (potenciar tipo, inmunidad a estado o potencia con PS bajos), **Movimientos** (tipo, categoría física/especial/estado, potencia, precisión, PP, efecto de estado opcional y descripción), **Objetos** (captura, curación, evolución o sin efecto, precio y sprite opcional), **Tiendas** (catálogo de objetos), **Misiones** (objetivos de capturar, visitar mapa, hablar con NPC o conseguir objeto, y recompensas), **Economía** (dinero inicial y moneda) y **Encuentros** (criaturas, niveles mínimo/máximo y peso por mapa). Todo se valida antes de aplicarse, entra en Deshacer/Rehacer del editor de mapas y se guarda con el proyecto desde la pestaña Mapa. La pestaña **Eventos** edita eventos por mapa (disparadores interactuar, pisar casilla o inicio de mapa; condiciones de misión/objeto/variable; acciones de diálogo, objeto, dinero, variable, combate, sonido, animación, teletransporte y script; opción «una vez»), combates de entrenador (individual/doble, 1–6 rivales, recompensa y textos) y scripts del DSL controlado (sin `eval`). El editor de criaturas permite asignar una habilidad.

En **Jugar**, la barra RPG muestra la criatura activa (nivel, tipos, PS), el dinero, los huevos y las misiones, con botones **Equipo**, **Mochila**, **Misiones** y **Crianza**. Al caminar por la hierba puede aparecer un encuentro salvaje (20 %) que inicia un combate real por turnos: se eligen movimientos (o Forcejeo sin PP), cambio de criatura, objetos de curación, esfera de captura (solo salvajes, con probabilidad visible) o huida. Los combates de entrenador se inician desde eventos y son individuales o dobles, sin captura ni huida. El combate aplica orden por velocidad, precisión, daño físico/especial, STAB, eficacia de tipos, críticos, estados (quemadura, veneno, parálisis, sueño), habilidades, IA básica y recompensas de experiencia/dinero; al capturar, la criatura va al equipo (o a la caja si hay 6) y se registra en las misiones; al perder se recupera el equipo. El guardado local es v3 e incluye variables de evento y eventos completados (migra v1/v2). Los huevos compatibles se crían desde el panel Crianza y eclosionan al caminar. La **Tendera Marta** abre la tienda del pueblo para comprar objetos o venderlos con el dinero de la partida. Los scripts de evento usan un DSL controlado sin acceso al navegador.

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
- **Barra RPG**: botones Equipo, Mochila, Misiones y Crianza para abrir sus paneles; en un encuentro salvaje se elige lanzar una esfera o huir; la tienda se abre hablando con la tendera y se cierra con «Cerrar».
- **Espacio de trabajo (Fase 4):** paneles acoplados tipo Unity: **Jerarquía** (mapas; toca uno para abrirlo en el editor), **Viewport** (Jugar / Mapa / Biblioteca), **Inspector** (contexto del mapa, estado del juego o ajustes de biblioteca) y **Recursos y consola** (recursos del proyecto disponibles/faltantes y registro de mensajes). Se ven a la vez en escritorio (≥ 1024 px) y en móvil en horizontal o tablet (600–1023 px); en vertical (< 600 px) se abren como cajones desde el dock inferior Jerarquía / Inspector / Consola.
- Pestaña **Mapa**: editor visual de mapas (herramientas Pincel, Borrar, Seleccionar, Pegar, NPC, Cartel, Inicio, Colisiones y Mover vista). Mientras está abierta, el personaje no responde al teclado ni al táctil.
- Pestaña **Biblioteca**: busca, filtra, marca favoritos, previsualiza, importa recursos, abre PNG en el editor de pixel art y aplica música/sprite/tileset al proyecto. Mientras está abierta, el personaje no responde al teclado.
- Pestaña **Pixel**: editor de pixel art táctil con selección, portapapeles, capas e importación/exportación PNG; el Inspector muestra herramienta, capa activa, selección, color, zoom y estado del lienzo. Al guardar se actualiza el mismo recurso en la biblioteca (o se crea uno nuevo) y, si el recurso está en uso, el juego se reinicia conservando la posición.
- Pestaña **Sprite**: editor de spritesheets (cualquier PNG de hasta 512 px) con rejilla configurable de fotogramas, fotograma activo, acciones de fotograma y vista previa; el Inspector muestra el fotograma activo, la rejilla y la dirección/fila previsualizada.
- Pestaña **Tileset**: editor de tilesets (cualquier PNG de hasta 512 px) con rejilla configurable de tiles, tile activo, acciones de tile y vista previa en mosaico; el Inspector muestra el tile activo y la rejilla.
- Pestaña **Animación**: editor de animaciones del proyecto (línea de tiempo, onion skin, vista previa, cuatro direcciones, exportación PNG/JSON); el Inspector muestra la animación activa y su rejilla.
- Pestaña **Audio**: editor de audio (forma de onda, selección, volumen, reproducción, recorte a WAV nuevo, importación local y música propia del mapa); el Inspector muestra la pista, la selección y la música del mapa.
- Pestaña **Criaturas**: editor de criaturas del proyecto (tipos, estadísticas, captura, crecimiento, learnset, evoluciones, crianza y recursos opcionales); el Inspector muestra la criatura activa.
- Pestaña **Datos RPG**: editor de tipos, movimientos, objetos, tiendas, misiones, economía y encuentros por mapa sobre el borrador; el Inspector muestra la sección y su resumen.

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
src/app/        interfaz (shell, pestañas, diálogos, editores de mapas, pixel art, sprites y tilesets, biblioteca); no importa Phaser
src/editor/     operaciones puras del editor de mapas, editor de pixel art, sprites y tilesets, y codificador PNG
src/engine/     adaptador Phaser 4, resolución de recursos y escena RPG (multicapa y conexiones)
src/library/    catálogo, búsqueda/filtros, SHA-256, importación, almacenes y servicio de biblioteca
src/projects/   modelo de proyecto v2, validador/migración, almacén en memoria, conexiones, ejemplo y ajustes (overrides)
src/storage/    IndexedDB compartida (recursos, overrides y proyectos) y guardado local versionado
src/assets/     manifiesto de la biblioteca inicial
src/shared/     utilidades puras (cuadrícula, emisor tipado)
tools/assets/   generador de recursos originales y miniaturas
tests/unit/     pruebas Vitest
docs/           especificación y seguimiento
public/assets/  recursos generados y public/assets/thumbs/ miniaturas 128×128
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

## Recursos

Los recursos de `public/assets/` se generan con `tools/assets/generate-assets.mjs`; las miniaturas 128×128 están en `public/assets/thumbs/`. Los recursos importados se guardan solo en el navegador (IndexedDB).
