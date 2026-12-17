# AGENTS.md — Instrucciones permanentes para OpenCode

## Prioridad de lectura
Antes de trabajar, lee:
1. `docs/MASTER_PLAN.md`
2. `docs/ARCHITECTURE.md`
3. `docs/ROADMAP.md`
4. `docs/DEVELOPMENT_LOG.md`
5. `docs/DECISIONS.md`

## Objetivo
Construir Pokémon RPG Studio: un estudio de creación de RPG 2D que funciona completamente en el navegador, utiliza Phaser como motor de ejecución y dispone de biblioteca integrada, editores visuales y sistemas RPG reutilizables.

## Reglas de trabajo
- Trabaja en tareas pequeñas, comprobables y ordenadas por fase.
- No implementes varias fases simultáneamente.
- No empieces una fase nueva hasta satisfacer los criterios de aceptación de la actual.
- Antes de añadir una dependencia, comprueba si la plataforma elegida ya ofrece la funcionalidad.
- Consulta documentación oficial y ejemplos de la versión instalada.
- No inventes API ni uses métodos obsoletos.
- Mantén TypeScript estricto cuando sea viable.
- Separa interfaz, motor, editores, recursos, almacenamiento y lógica RPG.
- No modifiques directamente el código fuente de Phaser.
- No crees botones decorativos ni funciones simuladas presentadas como terminadas.
- No elimines funciones existentes sin explicar el motivo y proteger los datos.
- Añade pruebas para la lógica importante.
- Mantén la aplicación ligera y evita cargar toda la biblioteca de recursos en memoria.

## Gestión del contexto
Al comenzar una sesión:
1. Lee el registro de desarrollo.
2. Comprueba el estado real del repositorio.
3. Identifica la siguiente tarea pendiente.
4. Inspecciona solo los archivos necesarios.

Al terminar una sesión:
- Actualiza `docs/DEVELOPMENT_LOG.md`.
- Registra cambios, archivos afectados, pruebas ejecutadas y resultados.
- Anota errores y riesgos pendientes.
- Indica una única próxima tarea concreta.
- Actualiza la hoja de ruta si cambió el estado de una tarea.

No confíes en la memoria de la conversación para conservar decisiones: registra las decisiones en los documentos del proyecto.

## Calidad y seguridad
- Ejecuta compilación, lint y pruebas disponibles antes de declarar una tarea terminada.
- No ocultes errores de TypeScript ni de compilación.
- Valida archivos importados, tamaños y formatos.
- Trata los scripts de usuario como código no confiable; no les concedas acceso ilimitado al navegador.
- No incluyas secretos, claves API ni credenciales en el repositorio.
- Documenta las licencias y procedencia de los recursos.

## Recursos y propiedad intelectual
La biblioteca inicial debe utilizar recursos originales, de dominio público o con licencias que permitan el uso previsto. No extraigas, incluyas ni redistribuyas sprites, música, sonidos, mapas, logotipos o material oficial de Pokémon sin autorización. La inspiración estética no autoriza copiar recursos protegidos.

## Decisiones técnicas
La arquitectura base propuesta utiliza Phaser, TypeScript y Vite. Verifica versiones estables y compatibilidad antes de fijarlas. Si una decisión afecta almacenamiento, formatos de proyecto, compatibilidad o arquitectura, documenta alternativas y consecuencias en `docs/DECISIONS.md` antes de implementarla.

## Forma de comunicación
Explica brevemente:
- qué vas a hacer;
- qué archivos cambiarás;
- cómo comprobarás que funciona.

Al finalizar, resume lo realizado y los resultados reales de las pruebas. Nunca afirmes que una prueba pasó si no la ejecutaste.
