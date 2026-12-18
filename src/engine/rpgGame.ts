// Fabrica del juego Phaser. Unica frontera entre la aplicacion y el motor.

import Phaser from 'phaser';
import type { Project } from '../projects/model';
import type { Direction } from '../shared/grid';
import type { GameSave, GameSnapshot } from '../storage/saveCodec';
import type { RpgState } from '../rpg/gameState';
import type { UseItemResult } from '../rpg/inventory';
import type { PlayerBattleCommand } from '../combat/battleFlow';
import type { StudioBus } from './events';
import { builtinResourceResolver, type ResourceResolver } from './resourceSource';
import { RPG_SCENE_KEY, RpgScene } from './scenes/RpgScene';

export type { EngineResourceSource, ResourceResolver } from './resourceSource';

export interface RpgGameOptions {
  readonly container: HTMLElement;
  readonly project: Project;
  readonly save: GameSave | null;
  readonly bus: StudioBus;
  /** Resuelve IDs de recurso a fuentes cargables; por defecto, solo el manifiesto incluido. */
  readonly resolveResource?: ResourceResolver;
  /** Estado inicial del control del personaje (false si el juego arranca en segundo plano). */
  readonly inputEnabled?: boolean;
  /** Mapa con el que arrancar (vista previa del editor); por defecto el guardado o el inicial. */
  readonly startMapId?: string;
}

export interface BattleTurnResponse {
  readonly ok: boolean;
  readonly error?: string;
  readonly messages?: readonly string[];
  readonly ended?: boolean;
}

export interface RpgGameHandle {
  getSnapshot(): GameSnapshot | null;
  getRpgState(): RpgState | null;
  resetToSpawn(): void;
  playSaveSfx(): void;
  setVirtualDirection(direction: Direction | null): void;
  triggerInteract(): void;
  dismissDialogue(): void;
  /** Desactiva el control del personaje mientras la UI esta en otra seccion (biblioteca). */
  setInputEnabled(enabled: boolean): void;
  /** Ejecuta un turno de combate con las ordenes del jugador. */
  submitBattleTurn(commands: readonly PlayerBattleCommand[]): BattleTurnResponse;
  /** Cierra la superposicion de un combate ya terminado. */
  closeBattle(): boolean;
  /** Usa un objeto de la mochila sobre la criatura activa. */
  useItem(itemId: string): UseItemResult | null;
  /** Cambia la criatura activa del equipo. */
  setActivePartyMember(index: number): boolean;
  /** Cria un huevo con dos criaturas del equipo. */
  createBreedingEgg(indexA: number, indexB: number): { readonly ok: boolean; readonly message?: string; readonly error?: string };
  /** Compra una unidad de un objeto de la tienda. */
  buyShopItem(shopId: string, itemId: string): { readonly ok: boolean; readonly message?: string; readonly error?: string };
  /** Pausa el control del personaje mientras hay un panel o tienda abiertos. */
  setModalOpen(open: boolean): void;
  destroy(): void;
}

export function createRpgGame(options: RpgGameOptions): RpgGameHandle {
  const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO,
    parent: options.container,
    width: options.project.game.viewportWidth,
    height: options.project.game.viewportHeight,
    backgroundColor: '#0b1016',
    pixelArt: true,
    roundPixels: true,
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    physics: {
      default: 'arcade',
      arcade: {
        gravity: { x: 0, y: 0 },
        debug: false,
      },
    },
    // Phaser instancia/registra la escena a partir de la instancia creada con sus datos.
    scene: [
      new RpgScene({
        project: options.project,
        bus: options.bus,
        save: options.save,
        resolveResource: options.resolveResource ?? builtinResourceResolver,
        inputEnabled: options.inputEnabled ?? true,
        ...(options.startMapId !== undefined ? { startMapId: options.startMapId } : {}),
      }),
    ],
  };

  const game = new Phaser.Game(config);

  const getScene = (): RpgScene | null => {
    const scene = game.scene.getScene(RPG_SCENE_KEY);
    return scene instanceof RpgScene ? scene : null;
  };

  return {
    getSnapshot: () => getScene()?.getSnapshot() ?? null,
    getRpgState: () => getScene()?.getRpgState() ?? null,
    resetToSpawn: () => getScene()?.resetToSpawn(),
    playSaveSfx: () => getScene()?.playSaveSfx(),
    setVirtualDirection: (direction: Direction | null) => getScene()?.setVirtualDirection(direction),
    triggerInteract: () => getScene()?.triggerInteract(),
    dismissDialogue: () => getScene()?.dismissDialogue(),
    setInputEnabled: (enabled: boolean) => getScene()?.setInputEnabled(enabled),
    submitBattleTurn: (commands: readonly PlayerBattleCommand[]) =>
      getScene()?.submitBattleTurn(commands) ?? { ok: false, error: 'El juego no está listo.' },
    closeBattle: () => getScene()?.closeBattle() ?? false,
    useItem: (itemId: string) => getScene()?.useItem(itemId) ?? null,
    setActivePartyMember: (index: number) => getScene()?.setActivePartyMember(index) ?? false,
    createBreedingEgg: (indexA: number, indexB: number) =>
      getScene()?.createBreedingEgg(indexA, indexB) ?? { ok: false, error: 'El juego no está listo.' },
    buyShopItem: (shopId: string, itemId: string) =>
      getScene()?.buyShopItem(shopId, itemId) ?? { ok: false, error: 'El juego no está listo.' },
    setModalOpen: (open: boolean) => getScene()?.setModalOpen(open),
    destroy: () => game.destroy(true),
  };
}
