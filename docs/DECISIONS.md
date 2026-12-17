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
**Decisión:** fijar `phaser` en `4.3.0` exacto (licencia MIT).  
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
**Contexto:** la política de propiedad intelectual exige recursos originales o licenciados.  
**Decisión:** los recursos iniciales (tileset, sprites de personaje/NPC, música y efectos) se generan de forma determinista con `tools/assets/generate-assets.mjs` (PNG y WAV propios), se guardan en `public/assets/` y se describen en el manifiesto tipado `src/assets/library.ts` con licencia MIT y procedencia.  
**Consecuencias:** cada recurso tiene ID, categoría, etiquetas, formato, dimensiones, ruta, licencia y versión. Regenerar con `npm run assets:generate`. No se incluye material de Pokémon.

## D-010 — Estructura de módulos inicial
**Estado:** CONFIRMADA (2026-12-16)  
Se crean solo los módulos con contenido real: `src/app/` (UI), `src/engine/` (adaptador Phaser y escenas), `src/projects/` (modelo y proyecto de ejemplo), `src/assets/` (manifiesto de biblioteca), `src/storage/` (persistencia), `src/shared/` (utilidades puras), `tools/assets/` (generación de recursos) y `tests/unit/`. `src/editors/`, `src/rpg/` y `src/multiplayer/` se crearán cuando tengan funcionalidad que implementar.

## D-011 — Nombre del producto y marca
**Estado:** ANOTADA (2026-12-16)  
Se mantiene el nombre "Pokémon RPG Studio" indicado en la especificación. El registro del nombre comercial puede suponer un riesgo de marca registrada de Nintendo/The Pokémon Company. Antes de cualquier distribución pública, revisar el nombre del producto. El contenido del repositorio y de la biblioteca es original y no usa recursos oficiales.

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

## Plantilla para nuevas decisiones
### D-XXX — Título
- Estado: PROPUESTA / CONFIRMADA / RECHAZADA
- Contexto:
- Alternativas:
- Decisión:
- Consecuencias:
- Fecha:
