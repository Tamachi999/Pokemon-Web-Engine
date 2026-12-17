# TESTING.md — Estrategia de pruebas

## Objetivo
Verificar que las funcionalidades son reales, persistentes y compatibles, no solo visualmente aparentes.

## Tipos de pruebas
- Unitarias: lógica de dominio, validaciones, cálculos RPG y transformaciones de datos.
- Integración: editores, almacenamiento, importadores y adaptador Phaser.
- E2E: flujos de usuario principales en navegador.
- Rendimiento: carga de mapas, sprites, audio y bibliotecas grandes.
- Compatibilidad: navegadores de escritorio y móviles objetivo.

## Herramientas (Fases 1–2)
- **Vitest 5.1.2** en entorno `node`: `npm test` (10 archivos, 109 pruebas en la Fase 2).
- **TypeScript 6.0.3** en modo estricto: `npm run typecheck`.
- **Vite 8.4.4**: `npm run build` y `npm run preview` para comprobar el build servido.
- **E2E:** pendiente de adoptar Playwright (D-008); no instalado en Termux. La verificación visual se realiza manualmente con `npm run dev` en el navegador.

## Reglas de prueba
- La lógica pura se prueba sin DOM ni Phaser (utilidades de cuadrícula, modelo de proyecto, códec de guardado, búsqueda/filtros, SHA-256, inspección de archivos, overrides y servicio de biblioteca).
- El almacenamiento se prueba con dobles inyectados (`KeyValueStorage`, `MemoryLibraryStore`); IndexedDB real, `localStorage`, canvas y blob URLs solo se ejercitan en el navegador.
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
