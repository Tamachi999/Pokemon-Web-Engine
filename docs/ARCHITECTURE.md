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
Manifiestos, metadatos, importadores, exportadores, miniaturas, licencias y carga bajo demanda.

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
- dependencias y licencias.

Definir esquemas versionados y validación de datos. No cambiar formatos persistidos sin migración.

## 5. Biblioteca

La biblioteca integrada debe incluir un manifiesto con ID, categoría, etiquetas, formato, dimensiones, licencia y ruta del recurso. Los proyectos deben referenciar recursos por ID, no por rutas frágiles.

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

## 11. Estructura implementada (Fase 1)

```text
src/
├── main.ts                 punto de entrada: monta la app
├── app/
│   ├── StudioApp.ts        shell DOM, botones y diálogos; no conoce Phaser
│   └── styles.css
├── engine/
│   ├── events.ts           StudioBus: eventos tipados motor -> UI
│   ├── rpgGame.ts          fábrica de Phaser.Game y handle público
│   └── scenes/RpgScene.ts  adaptador: tilemap, jugador, NPCs, cámara, audio, interacción
├── projects/
│   ├── model.ts            modelo versionado (formato v1, independiente de Phaser)
│   ├── validate.ts         validación estricta de datos no confiables
│   └── sampleProject.ts    proyecto "starter-pradera" (mapa ASCII 20x15)
├── assets/library.ts       manifiesto de biblioteca (IDs, metadatos, licencia MIT)
├── storage/
│   ├── saveCodec.ts        serialización/validación/migración pura del guardado
│   └── saveStore.ts        almacén sobre Storage inyectable (localStorage en navegador)
└── shared/
    ├── grid.ts             direcciones, tiles y conversiones de coordenadas
    └── emitter.ts          emisor de eventos tipado
tools/assets/generate-assets.mjs  generador determinista de PNG/WAV originales
tests/unit/                       pruebas Vitest de dominio, guardado y recursos
public/assets/                    recursos generados (MIT)
```

Reglas respetadas en Fase 1: la UI no importa Phaser; el dominio (`projects`, `storage`, `shared`, `assets`) no depende del DOM ni de Phaser; la escena consume datos de proyecto y referencias de recursos por ID.
