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
**Estado:** COMPLETADO (2026-12-16). Evidencia: `npm run build` compila con TypeScript 6.0.3 + Vite 8.4.4; decisiones D-003, D-004, D-007 a D-011 registradas; riesgos en `DEVELOPMENT_LOG.md`.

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
- [x] Manifiesto de recursos. (`src/assets/library.ts` ampliado con formato, licencia, `thumbnailPath`; catálogo unificado `src/library/`)
- [x] Categorías y etiquetas. (filtros por categoría y etiqueta, etiquetas normalizadas sin tildes ni duplicados)
- [x] Búsqueda y filtros. (búsqueda por nombre/descripción/etiquetas/licencia, solo favoritos, combinables)
- [x] Miniaturas. (`public/assets/thumbs/*.png` 128×128 generadas; miniaturas canvas para PNG importados e icono para WAV)
- [x] Carga bajo demanda. (tarjetas con miniatura ligera; imagen/audio completos solo en detalle o al pulsar "Escuchar")
- [x] Recursos iniciales licenciados. (6 recursos originales MIT con atribución y versión; licencias admitidas MIT/CC0/CC-BY/CC-BY-SA)
- [x] Importación básica. (PNG ≤ 1024×1024 y WAV PCM 16 bits ≤ 120 s; máx. 2 MB; duplicados por SHA-256; persistencia IndexedDB con respaldo en memoria)
- [x] Metadatos y licencias. (formulario con nombre, categoría, etiquetas, licencia, atribución, descripción y confirmación de derechos; detalle con metadatos)
- [x] Uso en un proyecto. (aplicar música, sprite del protagonista o tileset desde la biblioteca; persiste en IndexedDB; restaurar proyecto original)

**Aceptación:** usuario encuentra, previsualiza e importa un recurso y lo utiliza en un proyecto.  
**Estado:** IMPLEMENTADO (2026-12-16). Evidencia: `npm run typecheck` sin errores; `npm test` 10 archivos / 109 pruebas en verde (incluye SHA-256, validación PNG/WAV real, deduplicación, overrides y servicio de biblioteca); `npm run build` correcto; `vite preview` sirve index, bundle, recurso y miniatura (200). **Verificación pendiente:** probar manualmente en el móvil el flujo completo (pestañas, búsqueda/filtros/favoritos, importar PNG y WAV, persistencia tras recargar, aplicar música/sprite/tileset y restaurar) porque Termux no tiene navegador automatizable.

## Fase 3 — Editor de mapas
- [ ] Cuadrícula y zoom.
- [ ] Capas.
- [ ] Pintar y borrar tiles.
- [ ] Selección y copiar/pegar.
- [ ] Colisiones.
- [ ] Objetos y NPC.
- [ ] Conexiones entre mapas.
- [ ] Guardar y volver a abrir.
- [ ] Vista previa con Phaser.

**Aceptación:** mapa creado visualmente se conserva y se ejecuta correctamente.

## Fase 4 — Editores gráficos y audio
- [ ] Editor de pixel art.
- [ ] Editor de sprites.
- [ ] Editor de animaciones.
- [ ] Editor de tilesets.
- [ ] Editor de audio.
- [ ] Importación/exportación.
- [ ] Deshacer/rehacer donde corresponda.

**Aceptación:** crear o modificar un recurso, guardarlo en la biblioteca y usarlo en el juego.

## Fase 5 — Sistemas RPG
- [ ] Modelo de criaturas.
- [ ] Editor de criaturas.
- [ ] Encuentros.
- [ ] Captura.
- [ ] Inventario.
- [ ] Diálogos y NPC.
- [ ] Misiones.
- [ ] Experiencia y evolución.
- [ ] Crianza.
- [ ] Economía y tiendas.

**Aceptación:** bucle RPG básico jugable con datos editables.

## Fase 6 — Combate y eventos
- [ ] Motor de combate desacoplado de la UI.
- [ ] Combate individual.
- [ ] Combate doble/equipos.
- [ ] Habilidades y estados.
- [ ] IA básica.
- [ ] Editor visual de eventos.
- [ ] Scripts avanzados controlados.

**Aceptación:** combate configurable y eventos ejecutables en una partida de prueba.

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

## Regla de avance

Completar y verificar una fase antes de comenzar la siguiente. Si una tarea descubre un cambio arquitectónico necesario, registrar la decisión antes de continuar.
