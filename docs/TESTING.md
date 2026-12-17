# TESTING.md — Estrategia de pruebas

## Objetivo
Verificar que las funcionalidades son reales, persistentes y compatibles, no solo visualmente aparentes.

## Tipos de pruebas
- Unitarias: lógica de dominio, validaciones, cálculos RPG y transformaciones de datos.
- Integración: editores, almacenamiento, importadores y adaptador Phaser.
- E2E: flujos de usuario principales en navegador.
- Rendimiento: carga de mapas, sprites, audio y bibliotecas grandes.
- Compatibilidad: navegadores de escritorio y móviles objetivo.

## Herramientas (Fase 1)
- **Vitest 5.1.2** en entorno `node`: `npm test`.
- **TypeScript 6.0.3** en modo estricto: `npm run typecheck`.
- **Vite 8.4.4**: `npm run build`.
- **E2E:** pendiente de adoptar Playwright (D-008); no instalado en Termux. La verificación visual se realiza manualmente con `npm run dev` en el navegador.

## Reglas de prueba
- La lógica pura se prueba sin DOM ni Phaser (utilidades de cuadrícula, modelo de proyecto, códec de guardado).
- El almacenamiento se prueba con un `Storage` falso inyectado; nunca contra el navegador real.
- El manifiesto de recursos se valida contra los archivos reales de `public/assets/` (firma PNG/WAV, dimensiones, número de frames).
- Las pruebas se ejecutan antes de declarar una tarea terminada; si algo no se pudo ejecutar, se indica explícitamente en `DEVELOPMENT_LOG.md`.
- Los flujos que solo pueden comprobarse en navegador se listan como "verificación manual pendiente" hasta que exista E2E.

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
