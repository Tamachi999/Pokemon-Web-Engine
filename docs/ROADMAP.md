# ROADMAP.md — Hoja de ruta

Estados permitidos: `PENDIENTE`, `EN PROGRESO`, `BLOQUEADO`, `COMPLETADO`.

No marcar una tarea como completada sin pruebas o evidencia verificable.

## Fase 0 — Investigación y preparación
- [x] Revisar documentación oficial de Phaser.
- [x] Verificar versiones y compatibilidad.
- [x] Evaluar stack y dependencias.
- [x] Definir arquitectura y límites de módulos.
- [x] Crear repositorio y scripts.
- [x] Crear documentación del proyecto.
- [x] Identificar riesgos y estrategia de pruebas.

**Aceptación:** proyecto base reproducible, decisiones documentadas y compilación inicial correcta.  
**Estado:** COMPLETADO (2026-12-16). Evidencia: `npm run build` compila con TypeScript 6.0.3 + Vite 8.4.4; decisiones D-003, D-004 y D-007 a D-010 registradas; riesgos en `DEVELOPMENT_LOG.md`.

## Fase 1 — Núcleo funcional
- [x] Aplicación web base. (`src/app/StudioApp.ts`, `index.html`)
- [x] Integrar Phaser. (`phaser@4.3.0`, `src/engine/rpgGame.ts`)
- [x] Crear escena RPG. (`src/engine/scenes/RpgScene.ts`)
- [x] Cargar mapa de prueba basado en tiles. (mapa ASCII 20x15 -> tilemap Phaser)
- [x] Mostrar personaje animado. (spritesheet 4 direcciones x 3 fotogramas; animaciones en el proyecto)
- [x] Movimiento en cuatro direcciones. (WASD/flechas, eje único)
- [x] Colisiones. (`layer.setCollision` + collider Arcade; NPC inmóvil)
- [x] Cámara. (`setBounds`, `setZoom(3)`, `startFollow`)
- [x] NPC interactivo. (Guía Bruno, `E`/`Espacio`, líneas rotativas)
- [x] Audio de prueba. (música en bucle + SFX de interacción y guardado, WAV originales)
- [x] Guardado local básico. (`localStorage` versionado, validado y con reinicio)

**Aceptación:** prototipo jugable; se puede mover el personaje, colisionar, interactuar, oír audio, guardar y recuperar el estado básico.  
**Estado:** IMPLEMENTADO (2026-12-16). Evidencia: `npm run build` correcto, 49 pruebas Vitest en verde, `vite preview` sirve index, bundle y los 6 recursos. **Verificación pendiente:** no hay navegador automatizable en Termux, así que la prueba visual/interactiva en navegador real queda pendiente de confirmación manual antes de dar la fase por verificada.

## Fase 2 — Biblioteca
- [x] Manifiesto de recursos. (`src/assets/library.ts` ampliado con formato y `thumbnailPath`; catálogo unificado `src/library/`)
- [x] Categorías y etiquetas. (filtros por categoría y etiqueta, etiquetas normalizadas sin tildes ni duplicados)
- [x] Búsqueda y filtros. (búsqueda por nombre/descripción/etiquetas, solo favoritos, combinables)
- [x] Miniaturas. (`public/assets/thumbs/*.png` 128×128 generadas; miniaturas canvas para PNG importados e icono para WAV)
- [x] Carga bajo demanda. (tarjetas con miniatura ligera; imagen/audio completos solo en detalle o al pulsar "Escuchar")
- [x] Recursos iniciales. (6 recursos originales con versión y etiquetas)
- [x] Importación básica. (PNG ≤ 1024×1024 y máx. 2 MB; audio WAV/MP3/OGG/M4A/FLAC ≤ 120 s y máx. 24 MB con comprobación de reproducción en navegador; duplicados por SHA-256; persistencia IndexedDB con respaldo en memoria)
- [x] Metadatos. (formulario con nombre, categoría, etiquetas y descripción; detalle con metadatos)
- [x] Uso en un proyecto. (aplicar música, sprite del protagonista o tileset desde la biblioteca; persiste en IndexedDB; restaurar proyecto original)

**Aceptación:** usuario encuentra, previsualiza e importa un recurso y lo utiliza en un proyecto.  
**Estado:** IMPLEMENTADO (2026-12-16). Evidencia: `npm run typecheck` sin errores; `npm test` 10 archivos / 116 pruebas en verde (incluye SHA-256, validación PNG/audio real y sintética, deduplicación, overrides y servicio de biblioteca); `npm run build` correcto; `vite preview` sirve index, bundle, recurso y miniatura (200). **Verificación pendiente:** probar manualmente en el móvil el flujo completo (pestañas, búsqueda/filtros/favoritos, importar PNG y audio WAV/MP3/OGG/M4A/FLAC, persistencia tras recargar, aplicar música/sprite/tileset y restaurar) porque Termux no tiene navegador automatizable.

## Fase 3 — Editor de mapas
- [x] Cuadrícula y zoom. (canvas 2D con cuadrícula, zoom 12–40 px/casilla, desplazamiento con herramienta Mover vista y opción Aislar capa)
- [x] Capas. (añadir, eliminar, reordenar y elegir capa activa; render multicapa en el editor y en Phaser)
- [x] Pintar y borrar tiles. (pincel y borrador táctiles por arrastre sobre la capa activa; paleta del tileset con imagen de la biblioteca)
- [x] Selección y copiar/pegar. (selección rectangular, copiar al portapapeles en memoria y pegar en la casilla tocada)
- [x] Colisiones. (marcar/desmarcar tiles sólidos del tileset con validación de inicio/destinos; superposición de sólidos en el lienzo y colisiones en todas las capas)
- [x] Objetos y NPC. (crear/editar/mover/eliminar NPC y carteles; elegir spritesheet, dirección, fotograma y diálogo; mover el inicio del jugador y su dirección)
- [x] Conexiones entre mapas. (borde de salida, mapa destino y casilla destino validados; transiciones en Phaser conservando flags y música)
- [x] Guardar y volver a abrir. (proyecto v2 migrado desde v1, almacén `projects` en IndexedDB v2 con validación, respaldo en memoria, "Descartar" y aviso de cambios sin guardar)
- [x] Vista previa con Phaser. ("Probar mapa" guarda y abre la pestaña Jugar en el mapa seleccionado; el proyecto guardado se aplica también al jugador normal)

**Aceptación:** mapa creado visualmente se conserva y se ejecuta correctamente.  
**Estado:** IMPLEMENTADO Y ACEPTADO (2026-12-16). Evidencia: `npm run typecheck` sin errores; `npm test` 12 archivos / 139 pruebas en verde (nuevas pruebas de operaciones puras del editor, validación de conexiones, colisiones multicapa, migración v1→v2, `MemoryProjectStore` y salida por bordes); `npm run build` correcto; servidor Vite de desarrollo sirve la aplicación (200). El usuario dio el visto bueno («muy bien») y autorizó avanzar a la Fase 4; la lista de comprobación manual sigue en `docs/TESTING.md` por si hace falta repetirla.

## Fase 4 — Editores gráficos y audio
- [x] Rediseño de interfaz tipo Unity (D-016): paneles Jerarquía/Viewport/Inspector/Recursos-Console en escritorio y cajones en móvil. (`StudioApp.ts`, `styles.css`; Jerarquía navega mapas, Inspector muestra contexto/estado y Recursos/Consola lista recursos del proyecto y registro de mensajes; `MapEditorView` expone contexto y `selectMapById`, `LibraryView` avisa de importados/eliminados)
- [x] Editor de pixel art (base, D-017/D-018/D-019): lápiz, pincel 1–4 px, borrador, relleno, cuentagotas, línea, rectángulo (contorno), paleta/color, cuadrícula, zoom 1–24×, simetría ↔/↕, mover vista, deshacer/rehacer (50 pasos), lienzos nuevos 64×32 y 48×64, selección rectangular con copiar/cortar/pegar/mover/borrar, capas (hasta 8: añadir, duplicar, reordenar, ocultar y eliminar; se aplanan al guardar/exportar), apertura de PNG de la biblioteca, importación de PNG local como lienzo nuevo, exportación a PNG, guardado como recurso nuevo y actualización del mismo recurso (importado o incluido modificado, con restauración del original). Pendientes: tamaños personalizados en la UI, transformar/voltear selección, opacidad por capa y persistencia de capas.
- [x] Editor de sprites (base, D-020/D-021): modo spritesheet del editor para hojas de cualquier tamaño hasta 512×512 px con rejilla configurable (ancho/alto de fotograma, 16×16 por defecto, máx. 128 fotogramas; la hoja de personaje 48×64 conserva la rejilla 3×4 y la animación de caminar por dirección), rejilla y fotograma activo en el lienzo, edición confinada al fotograma, voltear ↔/↕, copiar/pegar/vaciar fotograma, vista previa en bucle (caminar por dirección en 48×64 o fila activa en otras hojas), importación/exportación PNG y guardado en el mismo recurso. Pendientes de 7.2: hojas de más de 512 px por lado, cambio de dimensiones/número de fotogramas del lienzo, reordenar/insertar fotogramas, umbral de transparencia y persistir la rejilla por recurso.
- [x] Editor de animaciones (base, D-024): pestaña **Animación** sobre el borrador del proyecto (se guarda con Guardar/Probar mapa y entra en Deshacer/Rehacer): lista de animaciones, alta/duplicado/eliminación, clave, spritesheet, rejilla de la hoja ajustable, velocidad 1–60 fps, bucle infinito o repeticiones, línea de tiempo con miniaturas y mover/quitar, selector de fotogramas de la hoja para añadir/reemplazar, vista previa con onion skin y respeto de repeticiones, creación de las cuatro direcciones de caminar (`<prefijo>-walk-*`), asignación al protagonista y exportación de tira PNG + metadatos JSON. Pendientes: importar animaciones desde JSON, umbral de transparencia y persistir la rejilla por recurso.
- [x] Editor de tilesets (base, D-022): modo tileset del editor (pestaña **Tileset**) para tilesets PNG de hasta 512×512 px con rejilla de tiles configurable (16×16 por defecto, 8 tiles en 64×32; máx. 128 tiles), tile activo seleccionable en lienzo y en el panel «Tiles», edición confinada al tile, voltear ↔/↕, copiar/pegar/vaciar, vista previa del tile repetido en mosaico, importación/exportación PNG y guardado en el mismo recurso (los tilesets 64×32 se aplican al mapa desde la Biblioteca). Pendientes de 7.4: agrupar tiles, autotiles, bordes y esquinas, terrenos, variantes, escena de prueba y persistir rejilla/metadatos; las colisiones ya se editan en el editor de mapas.
- [x] Editor de audio (base, D-025): pestaña **Audio** con selector de audios de la biblioteca, importación local validada, forma de onda con selección de inicio/fin, volumen 0–200 %, reproducción de la selección con Web Audio, guardado del recorte como recurso WAV nuevo (recorte + ganancia; ≤120 s y ≤24 MB; deduplicación existente) y música propia opcional por mapa (`ProjectMap.musicResourceId`) asignada al borrador del proyecto y usada por el motor al viajar entre mapas. Pendientes: fundidos, normalización, edición multipaso, volumen de música editable y persistir recortes como ajuste del recurso.
- [x] Importación/exportación (D-026): paquete portable JSON (`pokemon-rpg-studio-project-bundle` v1) con el proyecto, los ajustes y los recursos importados/modificados necesarios en base64; barra «Proyecto portable» en la Biblioteca con «Exportar proyecto» e «Importar proyecto…»; lectura validada por completo (formato, tamaños, `inspectResourceFile`, SHA-256 al restaurar, ajustes y `validateProject`) antes de sustituir el proyecto y reiniciar el juego. Pendientes: exportar recursos no usados y favoritos, compresión ZIP y vista previa antes de confirmar.
- [x] Deshacer/rehacer donde corresponda (D-023): historial de 40 pasos en el editor de mapas (pintar/borrar agrupado por trazo, capas, entidades, conexiones, tamaño, colisiones, inicio) además del historial existente en pixel art, sprites y tilesets.

**Aceptación:** crear o modificar un recurso, guardarlo en la biblioteca y usarlo en el juego.  
**Estado:** IMPLEMENTADO, VERIFICACIÓN MANUAL PENDIENTE (2026-12-17). Completados el espacio de trabajo tipo Unity base (D-016), el editor de pixel art con selección, capas e importación/exportación PNG (D-017/D-018/D-019), el editor de sprites con rejilla configurable (D-020/D-021), el editor de tilesets con rejilla configurable (D-022), deshacer/rehacer en el editor de mapas (D-023), el editor de animaciones (D-024), el editor de audio con música por mapa (D-025) y la importación/exportación de proyectos (D-026); evidencia: `npm run typecheck` sin errores, `npm test` 17 archivos / 205 pruebas en verde, `npm run build` correcto y servidor Vite (200). **Verificación manual pendiente** en el navegador/móvil (lista consolidada en `docs/TESTING.md`) para dar la fase por aceptada.

## Fase 5 — Sistemas RPG
- [x] Modelo de criaturas (D-027): formato de proyecto v3 con tipos, movimientos, criaturas (estadísticas base, tipos, tasa de captura, experiencia base, curva de crecimiento, learnset, evoluciones, rareza, hábitat, crianza, sprite/sonido opcionales), objetos, tiendas, misiones, economía y encuentros por mapa; validación completa y migración v1/v2 → v3.
- [x] Editor de criaturas (D-027): pestaña **Criaturas** con lista, alta/duplicado/eliminación, tipos, estadísticas, captura, crecimiento, learnset, evoluciones, crianza, sprite/sonido, vista previa y guardado en el borrador.
- [x] Encuentros (D-028/D-029): encuentros ponderados por mapa editables en **Datos RPG → Encuentros**; al pisar hierba (tile local 0) hay 20 % de probabilidad de encuentro salvaje, con nivel aleatorio en el rango.
- [x] Captura (D-028): lanzamiento de esferas desde el panel de encuentro con probabilidad visible; éxito añade la criatura al equipo (o a la caja si hay 6), fallo consume la esfera y la criatura sigue; se puede huir.
- [x] Inventario (D-028): mochila con dinero y objetos apilables (máx. 999), objetos de captura, curación y evolución usables sobre la criatura activa; guardado en v2.
- [x] Diálogos y NPC (D-028/D-029): los diálogos de NPC registran misiones de «hablar»; un NPC con tienda asignada muestra su diálogo y abre la tienda; selector de tienda en el formulario de NPC.
- [x] Misiones (D-028): objetivos de capturar, visitar mapa, hablar con NPC y conseguir objeto; progreso persistente, recompensas de dinero/objetos entregadas una sola vez y panel **Misiones**.
- [x] Experiencia y evolución (D-028): experiencia por captura, subida de nivel con recálculo de estadísticas, aprendizaje de movimientos (máx. 4), evolución por nivel encadenada y objeto de evolución.
- [x] Crianza (D-028): compatibilidad por grupo huevo desde el panel **Crianza**, huevo con especie base del primer progenitor y hasta 4 movimientos heredados; eclosión caminando (ciclos × 32 pasos) al equipo o a la caja; máximo 3 huevos.
- [x] Economía y tiendas (D-028/D-029): dinero inicial y moneda editables; tienda del pueblo abierta por la tendera Marta; compra con validación de dinero/stock; objeto de captura y curación en la tienda de ejemplo.

**Aceptación:** bucle RPG básico jugable con datos editables.  
**Estado:** IMPLEMENTADO, VERIFICACIÓN MANUAL PENDIENTE (2026-12-17). Completados el modelo y editor de criaturas (D-027), el bucle RPG jugable con encuentros, captura, inventario, misiones, experiencia/evolución, crianza, economía/tiendas, guardado v2 y NPC con tienda (D-028), y la pestaña **Datos RPG** para editar tipos, movimientos, objetos, tiendas, misiones, economía y encuentros (D-029); evidencia: `npm run typecheck` sin errores, `npm test` 21 archivos / 266 pruebas en verde, `npm run build` correcto y servidor Vite (200). **Verificación manual pendiente** en el navegador/móvil (lista consolidada en `docs/TESTING.md`). El combate completo con ataques y debilitamiento queda para la Fase 6.

## Fase 6 — Combate y eventos
- [x] Motor de combate desacoplado de la UI (D-030): `src/combat/battle.ts` puro con RNG inyectable, `battleFlow.ts` sobre el estado RPG y `ai.ts` para la IA básica.
- [x] Combate individual: turnos por velocidad, precisión, físico/especial, STAB, eficacia, críticos, PP/Forcejeo, cambio, objetos de curación, captura solo salvajes, huida, experiencia, dinero, misiones y derrota con recuperación.
- [x] Combate doble/equipos: `BattleDef` individual/doble con 1–6 rivales por bando, selección de órdenes para ambos activos y reemplazo automático.
- [x] Habilidades y estados: habilidades `type-boost`, `status-immunity` y `pinch-boost`; estados quemadura, veneno, parálisis y sueño (uno por combatiente); sección **Habilidades** en Datos RPG y selector en Criaturas.
- [x] IA básica: elección por daño esperado con variedad aleatoria.
- [x] Editor visual de eventos: pestaña **Eventos** (eventos por mapa con disparadores interactuar/pisar/inicio, condiciones, 9 acciones y opción «una vez»; combates; scripts), superposición de combate en Jugar.
- [x] Scripts avanzados controlados: DSL con `if/else/endif`, condiciones, acciones y límites estrictos sin `eval`; guardado v3 con variables y eventos completados (migra v1/v2).
- [x] Encuentros salvajes convertidos en combate real al pisar hierba.

**Aceptación:** combate configurable y eventos ejecutables en una partida de prueba.  
**Estado:** IMPLEMENTADO, VERIFICACIÓN MANUAL PENDIENTE (2026-12-17). Proyecto en formato v4 con habilidades, combates, scripts y eventos por mapa; motor de combate y eventos puro en `src/combat/` y `src/events/`, integración en `RpgScene`, superposición de combate, pestaña **Eventos**, **Habilidades** en Datos RPG y guardado v3. Evidencia: `npm run typecheck` sin errores, `npm test` 24 archivos / 297 pruebas en verde, `npm run build` correcto y servidor Vite (200). **Verificación manual pendiente** en el navegador/móvil (lista en `docs/TESTING.md`).

## Fase 7 — Exportación
- [ ] Formato de paquete de proyecto.
- [ ] Importar/exportar proyecto.
- [ ] Generar juego web independiente.
- [ ] Incluir solo recursos necesarios.
- [ ] Controles táctiles.
- [ ] Pruebas de compatibilidad.
- [ ] Documentar distribución.

**Aceptación:** juego exportado funciona sin el editor.

## Fase 8 — Multijugador
- [ ] Definir protocolo.
- [ ] Servidor y autenticación si se requieren.
- [ ] Sincronización de estado.
- [ ] Movimiento compartido.
- [ ] Intercambios.
- [ ] Combates online.
- [ ] Seguridad y pruebas de carga.

**Aceptación:** dos o más clientes pueden participar en una sesión de prueba estable.

## Pendiente de planificar — Integración con PokéAPI (D-014)
- [ ] Conexión del motor con PokéAPI para descargar recursos.
- [ ] Descarga bajo demanda en el cliente: solo los recursos necesarios, agrupados por categoría y generación.
- [ ] Caché local/offline de los recursos descargados (a detallar al planificar).
- [ ] Conjunto inicial reducido de recursos de PokéAPI incluido con el motor.

**Estado:** ANOTADO (2026-12-16), sin implementar. Se planificará en una fase posterior; no se adelanta trabajo de fases actuales.

## Regla de avance

Completar y verificar una fase antes de comenzar la siguiente. Si una tarea descubre un cambio arquitectónico necesario, registrar la decisión antes de continuar.
