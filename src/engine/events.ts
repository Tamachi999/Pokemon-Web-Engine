// Eventos que el motor Phaser comunica a la capa de aplicacion (UI).
// La UI nunca importa Phaser: solo escucha estos eventos.

import type { Emitter } from '../shared/emitter';

export type StudioEvents = {
  /** Mensaje para el panel de dialogo/aviso. speaker=null para mensajes del sistema. */
  'hud:message': { speaker: string | null; text: string };
  /** El mapa y el jugador ya estan creados en la escena. */
  'game:ready': { mapName: string };
};

export type StudioBus = Emitter<StudioEvents>;
