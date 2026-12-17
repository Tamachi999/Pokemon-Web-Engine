# POKÉMON RPG STUDIO
## Documento maestro de arquitectura, especificaciones y hoja de ruta

**Versión:** 1.0  
**Agente de desarrollo:** OpenCode  
**Modelo previsto:** DeepSeek V4.1 Flash Free  
**Plataforma del editor:** Navegador web  
**Motor de ejecución:** Phaser  
**Arquitectura:** Modular, extensible y offline-first

---

# 1. Visión del proyecto

Desarrollar Pokémon RPG Studio, un entorno web para crear videojuegos RPG 2D de captura, entrenamiento, exploración y combate de criaturas.

No se busca crear un único videojuego, sino una herramienta reutilizable que permita crear múltiples juegos con el mismo motor, editor, biblioteca y sistemas internos.

El producto incluirá:
- motor de ejecución basado en Phaser;
- editor visual;
- biblioteca integrada de recursos;
- herramientas para crear y modificar recursos;
- sistemas RPG reutilizables;
- pruebas y depuración;
- exportación de videojuegos independientes para web.

## Principios
1. Reutilización de sistemas.
2. Arquitectura modular.
3. Funcionamiento local sin Internet después de la primera carga.
4. Interfaz visual intuitiva.
5. Compatibilidad con dispositivos modestos.
6. Código documentado y probado.
7. Recursos editables.
8. Proyectos independientes.
9. Exportación web.
10. Desarrollo progresivo y verificable.

# 2. Decisiones de plataforma

- El editor será completamente web; no requerirá instalar una aplicación de escritorio.
- La interfaz priorizará ordenadores, pero será adaptable a tabletas y teléfonos.
- La biblioteca inicial estará incluida en el producto.
- La importación de recursos externos será opcional.
- El funcionamiento local será offline-first.
- Los servicios online solo serán necesarios para funciones que realmente los requieran, como multijugador o integraciones externas.

# 3. Tecnologías

Propuesta inicial, sujeta a verificación de versiones y compatibilidad:
- TypeScript: lenguaje principal.
- Phaser: motor 2D de ejecución.
- Vite: servidor de desarrollo y compilación.
- HTML5/CSS: interfaz web.
- IndexedDB: proyectos, datos y metadatos locales.
- OPFS: archivos grandes, si las pruebas justifican su uso.
- Service Worker: caché y funcionamiento offline.
- Web Workers: operaciones pesadas cuando sea necesario.
- WebSockets: comunicación multijugador futura.
- JSON: datos y configuraciones.
- Tiled: formato e interoperabilidad de mapas.

Documentación Phaser: https://docs.phaser.io/  
Ejemplos Phaser: https://phaser.io/examples

No desarrollar desde cero funciones que Phaser ya proporcione. Verificar la API de la versión realmente instalada.

# 4. Arquitectura general

Separar el producto en áreas:

## 4.1 Aplicación web
Inicio, proyectos, configuración, biblioteca, herramientas y espacio de trabajo.

## 4.2 Motor de ejecución
Phaser será responsable del renderizado, escenas, sprites, cámaras, animaciones, audio, entradas, físicas Arcade, colisiones y tilemaps.

## 4.3 Editores
- Editor de mapas.
- Editor de pixel art y sprites.
- Editor de animaciones.
- Editor de tilesets.
- Editor de audio.
- Editor de eventos.
- Editor de criaturas.
- Editor de objetos e interfaces.

## 4.4 Biblioteca
Administrará recursos incluidos, importados y creados.

## 4.5 Sistemas RPG
Movimiento, interacción, inventario, captura, criaturas, combate, evolución, crianza, misiones, economía, progresión y multijugador.

Mantener separados los datos del editor y los datos que consume el juego exportado.

# 5. Interfaz

Diseño oscuro, moderno, organizado y funcional. Priorizar el trabajo con ratón y teclado, con adaptación táctil.

Secciones:
1. Inicio.
2. Mis proyectos.
3. Crear proyecto.
4. Editor de mapas.
5. Editor de sprites.
6. Editor de animaciones.
7. Editor de tilesets.
8. Biblioteca.
9. Base de datos de criaturas.
10. Editor de objetos.
11. Editor de eventos.
12. Editor de audio.
13. Configuración del juego.
14. Pruebas y depuración.
15. Exportación.

Cambiar de herramienta sin perder el trabajo actual. Incorporar guardado automático y recuperación.

# 6. Biblioteca integrada de recursos

La primera versión incluirá una biblioteca inicial de recursos originales o debidamente licenciados, con estética pixel art inspirada en RPG clásicos de GBA.

No incluir ni redistribuir sprites, música, sonidos, mapas, logotipos ni otros recursos oficiales de Pokémon sin autorización.

Categorías:
- Personajes: protagonistas, NPC, entrenadores, comerciantes, profesores y personajes secundarios.
- Criaturas: sprites frontales, traseros y de campo; iconos, animaciones y variantes.
- Tilesets: terrenos, hierba, agua, arena, rocas, árboles, edificios, carreteras, mobiliario y decoración.
- Escenarios: pueblos, ciudades, rutas, bosques, cuevas, montañas, playas, islas e interiores.
- Objetos: captura, curación, equipamiento, materiales, evolución y misiones.
- Audio: música ambiental, ciudades, exploración, combate, sonidos de criaturas y efectos.

Cada recurso tendrá:
- identificador único;
- nombre y categoría;
- etiquetas;
- dimensiones y formato;
- metadatos;
- miniatura;
- referencia al archivo;
- información de licencia y procedencia;
- versión.

Implementar búsqueda, filtros, favoritos y detección de duplicados. Usar carga bajo demanda y miniaturas para reducir consumo de memoria.

# 7. Herramientas de creación

## 7.1 Editor de pixel art
Lápiz, pincel, borrador, relleno, selector de color, paletas, líneas, figuras, selección, capas, deshacer/rehacer, cuadrícula, zoom, simetría, importación y exportación PNG.

## 7.2 Editor de sprites
Crear e importar personajes y criaturas, cortar spritesheets, editar fotogramas, gestionar transparencias, cambiar dimensiones y previsualizar.

## 7.3 Editor de animaciones
Línea de tiempo, fotogramas, onion skin, velocidad, repetición, vista previa, animaciones en cuatro direcciones y exportación de spritesheets con metadatos.

## 7.4 Editor de tilesets
Crear y editar tiles, agruparlos, definir autotiles, bordes, esquinas, colisiones, terrenos, variantes y vistas previas.

## 7.5 Editor de audio
Importar, reproducir, recortar, ajustar volumen, visualizar forma de onda, organizar efectos y asignar música por mapa.

## 7.6 Generación asistida
Preparar una arquitectura opcional para integrar servicios de generación de recursos mediante IA. Los resultados deberán poder editarse manualmente. La generación no será necesaria para utilizar el motor ni deberá impedir el modo offline.

# 8. Editor de mapas

Editor basado en cuadrícula, capas y tilesets.

Funciones:
- crear mapas y modificar dimensiones;
- pintar, borrar, seleccionar, copiar y pegar;
- capas y autotiling;
- colisiones;
- objetos, personajes y NPC;
- zonas especiales y eventos;
- transiciones y conexiones;
- vista previa y guardado.

Separar capa visual, colisiones, objetos, eventos y personajes. Permitir mundos compuestos por múltiples mapas conectados.

# 9. Sistema de criaturas

Base de datos independiente del motor gráfico.

Cada criatura podrá definir:
- ID, nombre y descripción;
- tipos y estadísticas;
- habilidades y movimientos;
- experiencia y niveles;
- evoluciones y requisitos;
- rareza y hábitats;
- probabilidades de aparición;
- datos de crianza;
- sprites, animaciones y sonidos.

Crear criaturas desde el editor sin modificar el código del motor.

# 10. Sistemas RPG

Implementar como módulos independientes:
1. Movimiento y exploración.
2. Interacciones y diálogos.
3. NPC.
4. Misiones.
5. Inventario y tiendas.
6. Captura.
7. Entrenamiento y experiencia.
8. Evolución y crianza.
9. Progresión y economía.
10. Ciclo día/noche y clima.
11. Eventos y logros.

Los sistemas deben ser configurables desde el editor.

# 11. Motor de combate

Admitir combates individuales, dobles, por equipos y entre jugadores; habilidades, tipos, efectividad, estados alterados, animaciones, efectos visuales e IA.

Separar reglas y lógica de combate de la representación gráfica. Permitir configurar las reglas para juegos distintos.

# 12. Editor de eventos

Sistema visual para crear acciones:
- mostrar diálogo;
- mover personaje;
- cambiar mapa;
- iniciar combate;
- entregar objeto;
- activar misión;
- comprobar condiciones;
- cambiar variables;
- reproducir sonido;
- ejecutar animación;
- teletransportar;
- activar eventos temporales.

Incluir scripts para usuarios avanzados. Los scripts deben ejecutarse de forma controlada y no tener acceso ilimitado al navegador.

# 13. Multijugador

Preparar una arquitectura independiente para mundos compartidos, movimiento sincronizado, jugadores simultáneos, intercambios, combates, grupos, chat y eventos compartidos.

Los juegos individuales no deben necesitar servidor. El multijugador se implementará en una fase posterior.

# 14. Almacenamiento y offline

Diseñar una arquitectura offline-first:
- Service Worker;
- IndexedDB;
- OPFS cuando esté justificado;
- guardado automático;
- recuperación;
- versiones y copias de seguridad;
- importación y exportación.

La primera carga requerirá obtener la aplicación y sus recursos. Después, las funciones locales deberán funcionar sin Internet. No depender de servicios externos para guardar o ejecutar proyectos.

# 15. Importación y exportación

Formatos iniciales a evaluar: PNG, GIF, JSON, WAV, OGG, MP3, spritesheets, mapas Tiled y paquetes de recursos.

Cada proyecto podrá guardarse, duplicarse, importarse, exportarse, recuperarse y ejecutarse de forma independiente.

El videojuego exportado no necesitará el editor para funcionar.

# 16. Organización del repositorio

Estructura orientativa:

```text
pokemon-rpg-studio/
├── AGENTS.md
├── README.md
├── package.json
├── tsconfig.json
├── vite.config.ts
├── docs/
│   ├── MASTER_PLAN.md
│   ├── ARCHITECTURE.md
│   ├── ROADMAP.md
│   ├── DEVELOPMENT_LOG.md
│   ├── DECISIONS.md
│   └── TESTING.md
├── src/
│   ├── app/
│   ├── engine/
│   ├── editors/
│   ├── rpg/
│   ├── assets/
│   ├── storage/
│   ├── multiplayer/
│   ├── projects/
│   └── shared/
├── public/
│   └── assets/
└── tests/
    ├── unit/
    ├── integration/
    └── e2e/
```

La estructura podrá ajustarse con justificación técnica. No crear archivos vacíos solo para aparentar que un módulo existe.

# 17. Desarrollo por fases

## Fase 0 — Investigación y preparación
Investigar Phaser, verificar compatibilidad, diseñar arquitectura, crear repositorio y documentación.

## Fase 1 — Núcleo funcional
Integrar Phaser, aplicación web, escenas, sprites, personaje, movimiento, animaciones, colisiones, cámara, audio y guardado básico.

## Fase 2 — Biblioteca
Administrador de recursos, recursos iniciales, categorías, búsqueda, filtros, miniaturas, importación y metadatos.

## Fase 3 — Editor de mapas
Cuadrícula, capas, tilesets, pintura, colisiones, NPC, objetos, conexiones, vista previa y guardado.

## Fase 4 — Herramientas gráficas
Editor de pixel art, sprites, animaciones, tilesets y audio.

## Fase 5 — Sistemas RPG
Criaturas, captura, inventario, diálogos, NPC, misiones, evolución, experiencia, crianza y economía.

## Fase 6 — Combate y eventos
Combate, IA, habilidades, estados, editor visual de eventos y scripts controlados.

## Fase 7 — Exportación
Paquetes de proyectos, generación de juegos web independientes, optimización y pruebas.

## Fase 8 — Multijugador
Servidor, sincronización, conexiones, jugadores, intercambios y combates online.

Cada fase debe tener pruebas y criterios de aceptación antes de avanzar.

# 18. Reglas para OpenCode y DeepSeek

- Leer `AGENTS.md` y la documentación del proyecto al comenzar.
- Trabajar en tareas pequeñas y verificables.
- Consultar documentación oficial antes de usar API.
- No implementar todo en una sola ejecución.
- Mantener módulos independientes.
- Evitar archivos monolíticos y duplicación.
- No modificar el núcleo de Phaser.
- Fijar versiones compatibles.
- Documentar decisiones importantes.
- Ejecutar pruebas, compilación y verificaciones disponibles.
- No marcar como terminado un módulo cuya interfaz exista pero no funcione.
- No eliminar funciones ni datos sin autorización.
- No añadir dependencias sin justificación.

Al terminar cada sesión, actualizar `DEVELOPMENT_LOG.md` con fase actual, tareas completadas, archivos modificados, pruebas y resultados, problemas pendientes y próxima tarea concreta.

Las decisiones que afecten arquitectura, almacenamiento, formatos o compatibilidad deben registrarse en `DECISIONS.md`.

# 19. Primer encargo

Al recibir este documento, no desarrollar todas las funciones.

Primero:
1. Analizar el documento.
2. Investigar Phaser y su documentación.
3. Verificar tecnologías y versiones.
4. Diseñar arquitectura.
5. Preparar estructura del repositorio.
6. Crear `AGENTS.md` y documentos de planificación.
7. Identificar riesgos.
8. Definir pruebas iniciales.
9. Presentar un resumen técnico.

Después comenzar únicamente la Fase 1.

El primer prototipo debe demostrar:
- aplicación web;
- Phaser integrado;
- escena RPG;
- mapa con tiles;
- personaje animado;
- movimiento en cuatro direcciones;
- colisiones;
- cámara;
- NPC interactivo;
- audio;
- guardado local básico.

No avanzar hasta verificar estos elementos.

# 20. Definición de éxito

El proyecto estará terminado cuando un usuario pueda abrir el estudio en un navegador, crear un proyecto, utilizar la biblioteca, crear y editar personajes y criaturas, diseñar mapas, configurar eventos, crear sistemas RPG, probar el juego, guardarlo y exportarlo como videojuego web independiente.

**Objetivo final:** un estudio web completo, modular y reutilizable para desarrollar RPG de captura de criaturas, construido sobre una base tecnológica estable.
