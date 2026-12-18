// Eventos que el motor Phaser comunica a la capa de aplicacion (UI).
// La UI nunca importa Phaser: solo escucha estos eventos.

import type { Emitter } from '../shared/emitter';
import type { BattleState } from '../combat/battle';
import type { RpgState } from '../rpg/gameState';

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
  /** Estado RPG completo (equipo, caja, mochila, misiones, huevos, variables) tras cada cambio. */
  'rpg:state': { state: RpgState };
  /** Combate activo (Fase 6); null cuando se cierra el combate. */
  'rpg:battle': { battle: BattleState | null };
  /** Un NPC con tienda pide abrir la tienda indicada. */
  'rpg:shop': { shopId: string; npcName: string };
};

export type StudioBus = Emitter<StudioEvents>;
