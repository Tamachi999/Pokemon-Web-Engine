// Eventos que el motor Phaser comunica a la capa de aplicacion (UI).
// La UI nunca importa Phaser: solo escucha estos eventos.

import type { Emitter } from '../shared/emitter';

export type StudioEvents = {
  /**
   * Mensaje para el panel de dialogo/aviso.
   * speaker=null para mensajes del sistema.
   * blocking=true bloquea el movimiento y exige cerrar el dialogo (Interactuar o tocar el cuadro).
   * blocking=false es un aviso breve que se oculta solo.
   */
  'hud:message': { speaker: string | null; text: string; blocking: boolean };
  /** El dialogo bloqueante se ha cerrado. */
  'hud:dismiss': { dismissed: true };
  /** El mapa y el jugador ya estan creados en la escena. */
  'game:ready': { mapName: string };
};

export type StudioBus = Emitter<StudioEvents>;
