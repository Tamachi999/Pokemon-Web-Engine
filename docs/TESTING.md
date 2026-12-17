# TESTING.md — Estrategia de pruebas

## Objetivo
Verificar que las funcionalidades son reales, persistentes y compatibles, no solo visualmente aparentes.

## Tipos de pruebas
- Unitarias: lógica de dominio, validaciones, cálculos RPG y transformaciones de datos.
- Integración: editores, almacenamiento, importadores y adaptador Phaser.
- E2E: flujos de usuario principales en navegador.
- Rendimiento: carga de mapas, sprites, audio y bibliotecas grandes.
- Compatibilidad: navegadores de escritorio y móviles objetivo.

## Herramientas (Fases 1–4)
- **Vitest 5.1.2** en entorno `node`: `npm test` (13 archivos, 166 pruebas en la Fase 4).
- **TypeScript 6.0.3** en modo estricto: `npm run typecheck`.
- **Vite 8.4.4**: `npm run build` y `npm run preview` para comprobar el build servido.
- **E2E:** pendiente de adoptar Playwright (D-008); no instalado en Termux. La verificación visual se realiza manualmente con `npm run dev` en el navegador.

## Reglas de prueba
- La lógica pura se prueba sin DOM ni Phaser (utilidades de cuadrícula, modelo de proyecto, validación/migración de proyectos, operaciones del editor de mapas, conexiones entre mapas, operaciones del editor de pixel art con selección/portapapeles y capas, operaciones de fotogramas del spritesheet (rejilla configurable y hoja 48×64), codificador PNG verificado con `node:zlib.inflateSync`, códec de guardado, búsqueda/filtros, SHA-256, inspección de archivos, overrides y servicio de biblioteca incluida la actualización de importados).
- El almacenamiento se prueba con dobles inyectados (`KeyValueStorage`, `MemoryLibraryStore`, `MemoryProjectStore`); IndexedDB real, `localStorage`, canvas, punteros táctiles y blob URLs solo se ejercitan en el navegador.
- El manifiesto de recursos se valida contra los archivos reales de `public/assets/` (firma PNG/WAV, dimensiones, número de frames y miniaturas 128×128 en `public/assets/thumbs/`).
- Las importaciones se prueban con bytes reales de los recursos generados (PNG 64×32, PNG 48×64, PNG 128×128 y WAV) y con archivos corruptos o fuera de límites (firmas, cabeceras, duración > 120 s, tamaño > 2 MB en imágenes y > 24 MB en audio). Los contenedores MP3, OGG, M4A y FLAC se prueban con bytes sintéticos válidos y con casos rechazados (OGG sin Vorbis/Opus, MP4 con vídeo, M4A sin pista de audio, FLAC/ID3 truncados). La comprobación de reproducción con `Audio` y la medición de duración en navegador quedan dentro de la verificación manual.
- Las pruebas se ejecutan antes de declarar una tarea terminada; si algo no se pudo ejecutar, se indica explícitamente en `DEVELOPMENT_LOG.md`.
- Los flujos que solo pueden comprobarse en navegador se listan como "verificación manual pendiente" hasta que exista E2E.

## Verificación manual pendiente de la Fase 2 (navegador/móvil)
1. Abrir `Biblioteca`: lista de 6 recursos incluidos con miniaturas, categorías y etiquetas; buscar ("heroe", "musica"), filtrar por categoría/etiqueta y marcar favoritos (persisten al recargar).
2. Abrir el detalle: carga bajo demanda de imagen o audio; "Escuchar" reproduce y se detiene al salir.
3. Importar un PNG propio (48×64 o 64×32) y audios propios (WAV, MP3, OGG o M4A; también un WAV de más de 12 s o un audio de más de 2 MB): el selector debe mostrar archivos de audio; validaciones de error (archivo demasiado grande, formato raro, MP4 de vídeo, nombre vacío o demasiadas etiquetas), duplicado por SHA-256, miniatura, duración y persistencia tras recargar (IndexedDB). Reproducir el audio importado con "Escuchar" y usarlo como música del juego.
4. Aplicar música, sprite del protagonista y tileset desde el detalle: el juego se reinicia conservando la posición, usa el recurso y los ajustes siguen aplicados al recargar; "Restaurar proyecto original" vuelve a los recursos incluidos.
5. Intentar eliminar un recurso importado en uso (debe bloquearse) y eliminarlo tras restaurar (debe desaparecer y no reaparecer al recargar).
6. Escribir en el buscador y en el formulario con teclado: el personaje no debe moverse ni la página debe capturar W/A/S/D/espacios.

## Verificación manual pendiente de la Fase 3 (navegador/móvil)
1. Abrir la pestaña **Mapa**: se ve la Pradera de prueba con la cuadrícula, los tiles del tileset, los sólidos marcados en rojo y los marcadores de inicio (I), NPC (N) y cartel (C). Probar zoom −/＋, "Sólidos" y "Aislar capa"; con zoom alto, usar "Mover vista" para desplazarse.
2. Pintar y borrar: elegir un tile de la paleta, pintar tocando y arrastrando; cambiar a Borrar y vaciar casillas. Intentar pintar agua/árbol sobre el inicio (debe rechazarse con aviso) y comprobar que el borrador muestra "Cambios sin guardar".
3. Capas: añadir una capa, pintar en ella, subirla/bajarla y eliminarla; comprobar que la vista previa del lienzo cambia y que la capa 0 sigue siendo el suelo. Renombrar el mapa y redimensionarlo (comprobar que reducir dejando entidades fuera se rechaza).
4. Selección y portapapeles: arrastrar un rectángulo, pulsar "Copiar selección", tocar otra zona (modo Pegar) y comprobar que se pega; después "Quitar selección".
5. Colisiones: activar la herramienta Colisiones y tocar tiles de la paleta (debe cambiar entre Sólido/Paso); intentar marcar como sólido un tile usado por el inicio o por un destino de conexión (debe rechazarse).
6. NPC, carteles e inicio: crear un NPC con la herramienta NPC (elegir spritesheet, dirección, fotograma y varias líneas), editarlo, moverlo y eliminarlo; crear/editar un cartel; mover el inicio con la herramienta Inicio y cambiar su dirección inicial.
7. Conexiones y mapa nuevo: crear un mapa nuevo (p. ej. 10×8), añadir una conexión desde la Pradera por el borde derecho hacia una casilla transitable del mapa nuevo, guardar y pulsar "Probar mapa". En Jugar, caminar hasta el borde derecho y comprobar la transición al mapa nuevo, la posición/dirección de llegada y que se conservan los flags; volver a la Pradera si hay conexión de vuelta. Guardar la partida en el mapa nuevo y recargar la página: debe cargar en ese mapa.
8. Guardar y reabrir: pulsar "Guardar", recargar la página y comprobar que el mapa editado, las capas, NPC, carteles, colisiones y conexiones siguen ahí (IndexedDB). Comprobar que "Descartar" recupera el último guardado, que al salir con cambios sin guardar el navegador avisa y que "Probar mapa" arranca Phaser en el mapa seleccionado.
9. Ajustes de biblioteca: aplicar un tileset o sprite importado desde Biblioteca y volver a Mapa; el editor debe dibujar el tileset ajustado y los sprites disponibles en el formulario de NPC. Restaurar el proyecto original y comprobar que el proyecto editado se conserva.
10. Si IndexedDB no está disponible (p. ej. navegación privada/bloqueada), el editor debe mostrar el aviso de que los cambios solo durarán la sesión.

## Verificación manual del espacio de trabajo (Fase 4, D-016)
1. En móvil vertical (ancho < 600 px), abrir la app y comprobar que el viewport (Jugar) ocupa el área principal y aparece el dock inferior Jerarquía / Inspector / Consola. Abrir cada cajón, comprobar que se cierra con ✕, tocando el fondo y con Escape; comprobar que al cambiar de pestaña se cierra solo.
2. En Jerarquía, tocar un mapa (p. ej. el inicial o uno creado en la Fase 3): debe cambiar a la pestaña Mapa con ese mapa seleccionado; en el editor, editar algo y ver que el Inspector muestra mapa activo, tamaño, capas, entidad y «Cambios sin guardar».
3. En Inspector, revisar Jugar (mapa inicial, mapas, recursos disponibles, partida guardada), Mapa (contexto y validación) y Biblioteca (incluidos/importados y ajustes aplicados). Comprobar que se actualiza al guardar partida, importar/eliminar un recurso o aplicar/restaurar un ajuste.
4. En Recursos y consola, alternar Recursos (lista de recursos del proyecto con OK/Falta) y Consola (mensajes con hora; deben aparecer los avisos de guardado, ajustes, importación/eliminación y mensajes del juego).
5. Girar el móvil a horizontal (600–1023 px) o usar una tablet: deben verse a la vez Jerarquía, Viewport, Inspector y Consola abajo, sin dock de cajones; la marca desaparece de la barra superior y aparecen los botones Jerarquía / Inspector / Consola para plegar y desplegar cada panel. En Jugar, el marco del juego y la cruceta deben quedar en dos columnas. Probar a plegar Jerarquía e Inspector (el Viewport debe ensancharse) y Consola (debe ganar altura); en pantallas de poca altura (≤480 px) los controles y la consola se reducen. Redimensionar entre los tres rangos (<600, 600–1023, ≥1024) y verificar que el layout cambia sin recargar.

## Verificación manual pendiente del editor de pixel art (Fase 4, D-017)
1. Abrir la pestaña **Pixel**: aparece un lienzo de tileset 64×32 con cuadrícula y paleta. Probar lápiz (tamaño 1 y 4), borrador, relleno, cuentagotas (debe copiar el color y volver al lápiz), línea, rectángulo, simetría ↔/↕, cuadrícula, zoom −/＋ y Mover con zoom alto. Comprobar que deshacer/rehacer revierte y reaplica trazos y que el indicador pasa de «Borrador sin guardar» a «Cambios sin guardar» y vuelve a limpio al deshacer todo.
2. Guardar un lienzo nuevo (tileset 64×32 y spritesheet 48×64) con nombre, categoría, etiquetas y descripción: debe aparecer en **Biblioteca** con miniatura, abrirse en el detalle y seguir ahí tras recargar la página (IndexedDB). Intentar guardar con nombre vacío o etiquetas inválidas y comprobar el mensaje de error.
3. Abrir un PNG incluido desde el selector de la pestaña Pixel o con «Abrir en editor de pixel art» del detalle de Biblioteca: se edita en su mismo recurso y, al pulsar «Guardar cambios», la lista de Biblioteca mantiene el mismo número de recursos y el incluido aparece con la insignia «Incluido · modificado», sin tocar el archivo de `public/assets/`. Tras recargar sigue la versión modificada; al usarlo en el juego se ve la versión modificada. Pulsar «Restaurar versión original» en su detalle: pide confirmación, vuelve el nombre/imagen originales y, si estaba en uso, el juego se reinicia. Abrir un PNG importado: se edita directamente y «Guardar cambios» conserva su ID y fecha de importación, actualiza miniatura/tamaño y persiste tras recargar, sin crear otro recurso; guardar sin cambios no debe dar error de duplicado.
4. Usar el recurso guardado en el juego desde Biblioteca (tileset 64×32 o sprite 48×64 con «Usar aquí»), comprobar que el juego lo muestra y que el ajuste persiste. Volver a editar ese recurso en uso pintando un cambio compatible y guardar: el juego debe reiniciarse conservando la posición. Intentar cambiar su categoría o tamaño a uno incompatible con la ranura en uso (también con un incluido usado por defecto como sprite o tileset): el guardado debe bloquearse con un aviso.
5. Intentar abrir en el editor un PNG importado de más de 512 px por lado: debe rechazarse con un mensaje claro. Los audios no muestran el botón de abrir en pixel art. Comprobar el comportamiento táctil en vertical (<600 px) y en horizontal (600–1023 px): el lienzo se dibuja con el dedo, no desplaza la página, el panel lateral y los botones siguen accesibles, y el Inspector muestra el contexto del lienzo.
6. Intentar abrir otro lienzo con cambios sin guardar: debe pedir confirmación; si se cancela, se conserva el borrador. Comprobar que los avisos de apertura/guardado/error aparecen en la Consola del espacio de trabajo.
7. **Selección:** elegir la herramienta Selección, arrastrar un rectángulo (se ve el contorno discontinuo y el Inspector muestra tamaño/posición), Copiar, cambiar de capa o mover la selección, Pegar (debe pegarse en la esquina de la selección o centrada) y arrastrar dentro de la selección para mover los píxeles; cancelar un arrastre debe dejar la selección anterior. Probar Cortar, Borrar y Deseleccionar; deshacer debe revertir cada operación en un solo paso. Comprobar que pegar sobre otra figura no borra los píxeles transparentes del portapapeles.
8. **Capas:** en el panel Capas añadir una capa, pintar en ella y comprobar que tapa lo que hay debajo; alternar el ojo de visibilidad (el lienzo y el estado de cambios se actualizan), duplicar, subir/bajar y eliminar la capa activa (no debe poder eliminarse la última). Deshacer/rehacer debe restaurar capas y contenido. Guardar o exportar debe incluir solo las capas visibles y aplanar el resultado; el Inspector muestra la capa activa y el total.
9. **Importar/Exportar PNG:** pulsar Importar PNG y elegir un PNG local de ≤ 512 px: se abre como borrador nuevo con nombre/categoría detectados y no aparece en la biblioteca hasta Guardar. Probar un PNG de más de 512 px o un archivo que no sea PNG: debe rechazarse con aviso. Exportar PNG debe descargar un archivo con el nombre del recurso que, abierto de nuevo, conserve la imagen. Comprobar el comportamiento en móvil (descarga y selector de archivos de Android) y que los botones siguen siendo accesibles en vertical y horizontal.

## Verificación manual pendiente del editor de sprites (Fase 4, D-020 y D-021)
1. Abrir la pestaña **Sprite**: aparece un spritesheet nuevo 48×64 con la rejilla 3×4 de fotogramas de 16×16, el fotograma «Abajo 1» resaltado y el resto atenuado. El selector «Spritesheet» lista todos los PNG de la biblioteca (con sus dimensiones) además del lienzo nuevo; la categoría aparece fijada en Personajes y el Inspector muestra modo «Editor de sprites», fotograma activo, rejilla y vista previa.
2. Tocar otro fotograma en la lista o directamente en el lienzo: cambia el fotograma activo (el marco azul y el Inspector se actualizan) y la dirección de vista previa pasa a la de ese fotograma. Con lápiz, borrador, línea, rectángulo, relleno y simetría, comprobar que los trazos solo modifican el fotograma activo y no se salen a los vecinos (probar a arrastrar más allá del borde y rellenar un fondo vacío). El cuentagotas debe leer la composición y la selección/capas seguir actuando sobre la hoja completa.
3. Botones de fotograma: Voltear ↔, Voltear ↕, Copiar, Pegar en otro fotograma (debe reemplazarlo incluida la transparencia) y Vaciar; deshacer/rehacer debe revertir cada acción en un solo paso. El indicador de cambios sin guardar debe reflejar las ediciones.
4. Vista previa: pulsar Reproducir y comprobar que el muñeco alterna reposo/paso A/reposo/paso B (≈6 fps) en la dirección elegida; cambiar entre Abajo/Izquierda/Derecha/Arriba y pausar (debe quedar el reposo). Al salir de la pestaña Sprite la animación debe detenerse.
5. Abrir un spritesheet 48×64 de la biblioteca (incluido o importado) desde el selector o con «Abrir en editor de sprites» del detalle: editar un fotograma y «Guardar cambios» debe actualizar el mismo recurso (sin crear otro; los incluidos quedan como «Incluido · modificado» y se pueden restaurar); recargar y comprobar la persistencia. Si el recurso es el sprite del protagonista en uso, el juego debe reiniciarse conservando la posición y mostrar el fotograma editado al caminar.
6. **Hojas propias de otros tamaños:** importar desde la galería un spritesheet PNG de hasta 512×512 px que no mida 48×64 (p. ej. 128×128, 96×128, 128×64 o 64×32): debe abrirse como borrador nuevo con una rejilla sugerida (16×16 si divide ambos lados; si no, otro tamaño o la hoja entera como un fotograma) visible en el panel «Rejilla» y en el Inspector, sin aparecer en la biblioteca hasta Guardar. Cambiar «Ancho»/«Alto» del fotograma y pulsar «Aplicar rejilla»: los botones de fotogramas, la rejilla del lienzo y las miniaturas deben redistribuirse sin alterar los píxeles; probar valores inválidos (p. ej. 7 en una hoja de 128 px, 0, un valor mayor que la hoja o una rejilla de más de 128 fotogramas como 16 en 512×512) y comprobar que se rechazan con aviso y los campos vuelven a la rejilla anterior. En una hoja que no sea 48×64 no aparecen los botones de dirección y la vista previa reproduce los fotogramas de la fila activa (en pausa muestra el fotograma activo). Copiar un fotograma y cambiar la rejilla a otro tamaño debe impedir pegar con un aviso. Guardar y reabrir: el recurso conserva su tamaño y se actualiza en la biblioteca; un PNG 48×64 guardado como Personajes se puede aplicar como sprite del protagonista y uno de otro tamaño no (bloqueo por ranura). Exportar produce un PNG del mismo tamaño que, reabierto, conserva la imagen.
7. **Límites y detalle de biblioteca:** un PNG de más de 512 px por lado debe rechazarse con un mensaje claro tanto al importar como al abrir desde la biblioteca. Los audios no muestran botones de abrir en editores. El botón «Abrir en editor de sprites» aparece para cualquier PNG de la biblioteca y abre esa hoja con su rejilla sugerida. Verificar el comportamiento táctil en vertical y horizontal (campos numéricos, cuadrícula desplazable de muchos fotogramas, selector de archivos de Android y descarga PNG).

## Flujos críticos
1. Crear proyecto.
2. Guardar y reabrir proyecto.
3. Crear mapa, pintarlo y conservarlo.
4. Colocar personaje y comprobar colisiones.
5. Crear/importar recurso y utilizarlo.
6. Crear criatura y usarla en una partida.
7. Exportar juego y ejecutarlo sin editor.

## Criterio de finalización
Una tarea solo se considera terminada si:
- compila;
- las pruebas relevantes pasan;
- los errores conocidos están documentados;
- se actualiza el registro de desarrollo.

## Verificación manual pendiente del editor de tilesets (Fase 4, D-022)
1. Abrir la pestaña **Tileset**: aparece un tileset nuevo 64×32 con la rejilla 4×2 de tiles de 16×16 («Tile 1» resaltado y el resto atenuado), el selector «Tileset» lista todos los PNG de la biblioteca además del lienzo nuevo, la categoría está fijada en Tilesets y el Inspector muestra modo «Editor de tilesets», tile activo y rejilla.
2. Tocar otro tile en el lienzo o en el panel «Tiles»: debe quedar activo (solo ese tile se edita con lápiz, figuras, relleno y simetría); la selección y las capas siguen actuando sobre la hoja completa.
3. Acciones del tile: voltear ↔ y ↕, copiar, pegar en otro tile (si coincide el tamaño) y vaciar, con deshacer/rehacer; la vista previa en mosaico debe actualizarse al cambiar de tile o editarlo.
4. Abrir el tileset incluido 64×32 de la biblioteca (selector o «Abrir en editor de tilesets»): editar un tile y «Guardar cambios» debe actualizar el mismo recurso (sin crear otro; los incluidos quedan como «Incluido · modificado» y se pueden restaurar); recargar y comprobar la persistencia. Si el tileset está en uso en el mapa, el juego debe reiniciarse conservando la posición y el editor de mapas debe dibujar los tiles nuevos al volver a la pestaña Mapa.
5. Rejilla: importar un PNG de tileset de otro tamaño (p. ej. 96×64 o 128×128, ≤ 512 px) como borrador nuevo; comprobar la rejilla sugerida, cambiar «Ancho»/«Alto» y pulsar «Aplicar rejilla» sin alterar los píxeles, y que los valores inválidos se rechazan con aviso. Guardar el recurso: conserva su tamaño y aparece en la biblioteca; un tileset 64×32 se puede aplicar al mapa y otro tamaño no (bloqueo por ranura). Exportar produce un PNG del mismo tamaño que, reabierto, conserva la imagen.
6. Límites: un PNG de más de 512 px por lado se rechaza con un mensaje claro; «Abrir en editor de tilesets» aparece para cualquier PNG y los audios no lo muestran. Verificar el comportamiento táctil en vertical y horizontal.
