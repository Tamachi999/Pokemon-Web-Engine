// Escena RPG de la Fase 1: adapta los datos del proyecto a Phaser 4.
// No contiene reglas de negocio: lee el modelo, construye tilemap/NPC/jugador y emite eventos.

import Phaser from 'phaser';
import { connectionForExit } from '../../projects/connections';
import type { AnimationDef, MapConnection, MapNpc, Project, ProjectMap, TilesetDef } from '../../projects/model';
import { collectProjectResourceIds } from '../../projects/resources';
import { findMap } from '../../projects/validate';
import {
  DIRECTION_VECTORS,
  facingTile,
  pixelToTile,
  tileToPixelCenter,
  type Direction,
} from '../../shared/grid';
import {
  createInitialFlags,
  type GameFlags,
  type GameSave,
  type GameSnapshot,
} from '../../storage/saveCodec';
import type { StudioBus } from '../events';
import type { ResourceResolver } from '../resourceSource';
import {
  ENCOUNTER_STEP_CHANCE,
  isEncounterTile,
  rollEncounter,
  type WildEncounter,
} from '../../rpg/creatureLogic';
import {
  advanceBreeding,
  applyBagUse,
  breedPartyMembers,
  buyShopItem,
  createInitialRpgState,
  emptyRpgState,
  recordMapVisit,
  recordQuestEvent,
  setActiveCreature,
  useBagItem,
  type RpgState,
} from '../../rpg/gameState';
import type { UseItemResult } from '../../rpg/inventory';
import type { BattleState } from '../../combat/battle';
import {
  performBattleTurn,
  startTrainerBattle,
  startWildBattle,
  type PlayerBattleCommand,
} from '../../combat/battleFlow';
import {
  executeTriggeredEvents,
  type EventExecutionOutcome,
  type EventTeleport,
  type EventTriggerRequest,
} from '../../events/eventEngine';

export const RPG_SCENE_KEY = 'rpg-world';

export interface RpgSceneData {
  readonly project: Project;
  readonly bus: StudioBus;
  readonly save: GameSave | null;
  readonly resolveResource: ResourceResolver;
  readonly inputEnabled?: boolean;
  /** Mapa con el que arrancar (vista previa del editor); si falta se usa el guardado o el inicial. */
  readonly startMapId?: string;
}

type HeldKeys = Record<'W' | 'A' | 'S' | 'D' | 'E' | 'SPACE', Phaser.Input.Keyboard.Key>;

interface NpcInstance {
  readonly def: MapNpc;
  readonly sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody;
  lineIndex: number;
}

const BODY_WIDTH = 10;
const BODY_HEIGHT = 8;
const BODY_OFFSET_X = 3;
const BODY_OFFSET_Y = 8;
/** Pasos (en pixeles recorridos) entre comprobaciones de eclosión de huevos. */
const BREEDING_PIXEL_STEP = 24;

export interface EggResult {
  readonly ok: boolean;
  readonly message?: string;
  readonly error?: string;
}

export interface SceneBattleTurnResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly messages?: readonly string[];
  readonly ended?: boolean;
}

export class RpgScene extends Phaser.Scene {
  private readonly project: Project;
  private readonly bus: StudioBus;
  private readonly initialSave: GameSave | null;
  private readonly resolveResource: ResourceResolver;
  private readonly startMapId: string | null;
  private readonly missingResources: string[] = [];
  private startMusic: (() => void) | null = null;

  private mapDef: ProjectMap | null = null;
  private player: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody | null = null;
  private npcs: NpcInstance[] = [];
  private tilemapLayers: Phaser.Tilemaps.TilemapLayer[] = [];
  private colliders: Phaser.Physics.Arcade.Collider[] = [];
  private cursors: Phaser.Types.Input.Keyboard.CursorKeys | null = null;
  private heldKeys: HeldKeys | null = null;
  private music: Phaser.Sound.BaseSound | null = null;
  private musicId: string | null = null;

  private tileSize = 16;
  private facing: Direction = 'down';
  private flags: GameFlags = createInitialFlags();
  private virtualDirection: Direction | null = null;
  private dialogueOpen = false;
  private ready = false;
  private inputEnabled = true;
  private rpgState: RpgState = emptyRpgState();
  private activeBattle: BattleState | null = null;
  private modalOpen = false;
  private lastEncounterTileKey: string | null = null;
  private lastTileKey: string | null = null;
  private eventDepth = 0;
  private breedingPixels = 0;

  constructor(data: RpgSceneData) {
    super({ key: RPG_SCENE_KEY });
    this.project = data.project;
    this.bus = data.bus;
    this.initialSave = data.save;
    this.resolveResource = data.resolveResource;
    this.inputEnabled = data.inputEnabled ?? true;
    this.startMapId = data.startMapId ?? null;
  }

  preload(): void {
    this.load.on('loaderror', (file: { key?: string }) => {
      this.openBlockingDialogue(null, `No se pudo cargar el recurso "${file.key ?? 'desconocido'}".`);
    });

    for (const resourceId of collectProjectResourceIds(this.project)) {
      const source = this.resolveResource(resourceId);
      if (!source) {
        this.missingResources.push(resourceId);
        continue;
      }
      if (source.category === 'spritesheet') {
        const { frameWidth, frameHeight } = source;
        if (!frameWidth || !frameHeight) {
          this.missingResources.push(resourceId);
          continue;
        }
        this.load.spritesheet(source.id, source.url, { frameWidth, frameHeight });
      } else if (source.category === 'tileset') {
        this.load.image(source.id, source.url);
      } else {
        this.load.audio(source.id, source.url);
      }
    }
  }

  create(): void {
    const mapDef =
      findMap(this.project, this.startMapId ?? this.initialSave?.mapId ?? this.project.startMapId)
      ?? findMap(this.project, this.project.startMapId);
    if (!mapDef) throw new Error('No se encontro el mapa inicial del proyecto.');
    const tilesetDef = this.project.tilesets.find((tileset) => tileset.id === mapDef.tilesetId);
    if (!tilesetDef) throw new Error(`No se encontro el tileset "${mapDef.tilesetId}".`);

    this.tileSize = tilesetDef.tileWidth;
    this.createAnimations();
    const spawn = this.resolveStartState(mapDef);
    this.facing = spawn.direction;
    this.player = this.createPlayer(spawn.x, spawn.y, spawn.direction);
    this.setupCamera();
    this.loadMap(mapDef);
    this.setupInput();
    this.setupAudio();

    // Estado RPG: se conserva el del guardado si tiene equipo; si no, partida nueva.
    const savedRpg = this.initialSave?.rpg;
    this.rpgState = savedRpg && savedRpg.party.length > 0 ? savedRpg : createInitialRpgState(this.project);
    this.ready = true;
    this.bus.emit('game:ready', { mapName: mapDef.name });
    this.emitRpgState();
    for (const message of this.enterMap(mapDef.id)) {
      this.bus.emit('hud:message', { speaker: null, text: message, blocking: false });
    }
    if (this.missingResources.length > 0) {
      this.openBlockingDialogue(
        null,
        `No se pudieron encontrar estos recursos: ${this.missingResources.join(', ')}. Revisa la biblioteca.`,
      );
    } else {
      this.runMapEvents({ kind: 'map-start' }, mapDef);
    }
  }

  update(_time: number, delta: number): void {
    if (!this.ready || !this.player || !this.heldKeys || !this.cursors) return;

    const keys = this.heldKeys;
    const cursors = this.cursors;
    const body = this.player.body;

    // La biblioteca u otra seccion tiene el foco, hay un modal abierto o un
    // combate activo: el personaje no se mueve ni interactua.
    if (!this.inputEnabled || this.modalOpen || this.activeBattle) {
      body.setVelocity(0, 0);
      this.stopWalking();
      return;
    }

    const interactPressed = Phaser.Input.Keyboard.JustDown(keys.E) || Phaser.Input.Keyboard.JustDown(keys.SPACE);

    // Con un dialogo abierto el personaje no se mueve; Interactuar lo cierra.
    if (this.dialogueOpen) {
      body.setVelocity(0, 0);
      this.stopWalking();
      if (interactPressed) this.interact();
      return;
    }

    let direction: Direction | null = null;
    if (keys.W.isDown || cursors.up.isDown) direction = 'up';
    else if (keys.S.isDown || cursors.down.isDown) direction = 'down';
    else if (keys.A.isDown || cursors.left.isDown) direction = 'left';
    else if (keys.D.isDown || cursors.right.isDown) direction = 'right';
    else if (this.virtualDirection) direction = this.virtualDirection;

    if (direction) {
      const vector = DIRECTION_VECTORS[direction];
      const speed = this.project.game.playerSpeed;
      body.setVelocity(vector.x * speed, vector.y * speed);
      this.facing = direction;
      const animationKey = this.project.player.walkAnimations[direction];
      if (!this.player.anims.isPlaying || this.player.anims.currentAnim?.key !== animationKey) {
        this.player.play(animationKey, true);
      }
      if (this.tryTravel(direction)) return;
      this.advanceBreedingBy(direction, delta);
      if (this.checkTileEvents()) return;
    } else {
      body.setVelocity(0, 0);
      this.stopWalking();
    }

    if (interactPressed) {
      this.interact();
      return;
    }
    if (direction && this.checkEncounterStep()) return;
  }

  // -------------------------------------------------------------------------
  // API publica para la aplicacion
  // -------------------------------------------------------------------------

  getSnapshot(): GameSnapshot | null {
    if (!this.ready || !this.player || !this.mapDef) return null;
    return {
      mapId: this.mapDef.id,
      player: {
        x: this.player.x,
        y: this.player.y,
        direction: this.facing,
      },
      flags: { ...this.flags },
      rpg: this.rpgState,
    };
  }

  getRpgState(): RpgState {
    return this.rpgState;
  }

  resetToSpawn(): void {
    if (!this.ready || !this.player || !this.mapDef) return;
    this.dialogueOpen = false;
    this.virtualDirection = null;
    const spawnTile = this.mapDef.playerSpawn;
    const position = tileToPixelCenter(spawnTile.tileX, spawnTile.tileY, this.tileSize);
    this.player.setPosition(position.x, position.y);
    this.player.body.reset(position.x, position.y);
    this.facing = spawnTile.direction;
    this.flags = createInitialFlags();
    this.player.anims.stop();
    this.player.setFrame(this.idleFrameFor(this.facing));
    for (const npc of this.npcs) npc.lineIndex = 0;
    this.activeBattle = null;
    this.modalOpen = false;
    this.lastEncounterTileKey = null;
    this.lastTileKey = null;
    this.breedingPixels = 0;
    this.rpgState = createInitialRpgState(this.project);
    this.bus.emit('rpg:battle', { battle: null });
    for (const message of this.enterMap(this.mapDef.id)) {
      this.bus.emit('hud:message', { speaker: null, text: message, blocking: false });
    }
    this.runMapEvents({ kind: 'map-start' }, this.mapDef);
  }

  // -------------------------------------------------------------------------
  // Acciones RPG (las llama la UI a traves de RpgGameHandle)
  // -------------------------------------------------------------------------

  /** Ejecuta un turno de combate con las ordenes del jugador. */
  submitBattleTurn(commands: readonly PlayerBattleCommand[]): SceneBattleTurnResult {
    if (!this.activeBattle) return { ok: false, error: 'No hay ningún combate activo.' };
    const outcome = performBattleTurn(this.project, this.rpgState, this.activeBattle, commands, Math.random);
    if (!outcome.ok) return { ok: false, error: outcome.error ?? 'No se pudo resolver el turno.' };
    this.rpgState = outcome.rpg;
    this.activeBattle = outcome.battle;
    this.emitRpgState();
    this.bus.emit('rpg:battle', { battle: this.activeBattle });
    return { ok: true, messages: outcome.messages, ended: outcome.ended };
  }

  /** Cierra la superposicion de un combate ya terminado y devuelve el control. */
  closeBattle(): boolean {
    if (!this.activeBattle || !this.activeBattle.finished) return false;
    this.activeBattle = null;
    this.virtualDirection = null;
    this.bus.emit('rpg:battle', { battle: null });
    return true;
  }

  /** Usa un objeto de la mochila sobre la criatura activa. */
  useItem(itemId: string): UseItemResult {
    const result = useBagItem(this.project, this.rpgState, itemId);
    if (!result.ok) return result;
    this.rpgState = applyBagUse(this.rpgState, result);
    this.emitRpgState();
    return result;
  }

  /** Cambia la criatura activa del equipo. */
  setActivePartyMember(index: number): boolean {
    const result = setActiveCreature(this.rpgState, index);
    if (result.state === this.rpgState) return false;
    this.rpgState = result.state;
    this.emitRpgState();
    return true;
  }

  /** Cria un huevo a partir de dos criaturas del equipo. */
  createBreedingEgg(indexA: number, indexB: number): EggResult {
    const result = breedPartyMembers(this.project, this.rpgState, indexA, indexB);
    if (!result.ok) return { ok: false, error: result.error ?? 'No se pudo criar el huevo.' };
    this.rpgState = result.state;
    this.emitRpgState();
    return { ok: true, message: result.message };
  }

  /** Compra una unidad de un objeto de la tienda. */
  buyShopItem(shopId: string, itemId: string): EggResult {
    const result = buyShopItem(this.project, this.rpgState, shopId, itemId);
    if (!result.ok) return { ok: false, error: result.error ?? 'No se pudo comprar.' };
    this.rpgState = result.state;
    this.emitRpgState();
    return { ok: true, message: result.messages.join(' ') };
  }

  /** Pausa o reanuda el control mientras la UI muestra un panel o tienda. */
  setModalOpen(open: boolean): void {
    this.modalOpen = open;
    this.virtualDirection = null;
    if (open && this.player) {
      this.player.body.setVelocity(0, 0);
      this.stopWalking();
    }
  }

  private emitRpgState(): void {
    this.bus.emit('rpg:state', { state: this.rpgState });
  }

  /** Registra la visita al mapa (misiones) y devuelve los avisos de misión. */
  private enterMap(mapId: string): readonly string[] {
    const result = recordMapVisit(this.project, this.rpgState, mapId);
    this.rpgState = result.state;
    this.emitRpgState();
    return result.messages;
  }

  private startEncounter(encounter: WildEncounter): void {
    if (!this.player) return;
    const started = startWildBattle(this.project, this.rpgState, encounter);
    if (!started.ok || !started.battle) {
      this.bus.emit('hud:message', {
        speaker: null,
        text: started.error ?? 'No se pudo iniciar el encuentro.',
        blocking: false,
      });
      return;
    }
    this.activeBattle = started.battle;
    this.virtualDirection = null;
    this.player.body.setVelocity(0, 0);
    this.stopWalking();
    this.bus.emit('rpg:battle', { battle: started.battle });
  }

  /** Dispara los eventos de tipo enter-tile al pisar una casilla nueva. */
  private checkTileEvents(): boolean {
    if (!this.player || !this.mapDef) return false;
    const tile = pixelToTile(this.player.x, this.player.y, this.tileSize);
    const key = `${this.mapDef.id}:${tile.x},${tile.y}`;
    if (key === this.lastTileKey) return false;
    this.lastTileKey = key;
    return this.runMapEvents({ kind: 'enter-tile', tileX: tile.x, tileY: tile.y }, this.mapDef);
  }

  /**
   * Ejecuta los eventos que coinciden con el disparador indicado. Devuelve
   * true si al menos un evento se ejecuto (para que interactuar no hable
   * tambien con el NPC/cartel de la misma casilla).
   */
  private runMapEvents(request: EventTriggerRequest, mapDef: ProjectMap | null): boolean {
    if (!mapDef || this.eventDepth >= 8) return false;
    this.eventDepth += 1;
    try {
      const outcome = executeTriggeredEvents(this.project, mapDef, this.rpgState, request);
      if (!outcome.executed) {
        if (outcome.state !== this.rpgState) {
          this.rpgState = outcome.state;
          this.emitRpgState();
        }
        return false;
      }
      if (outcome.state !== this.rpgState) {
        this.rpgState = outcome.state;
        this.emitRpgState();
      }
      this.applyEventOutcome(outcome);
      return true;
    } finally {
      this.eventDepth -= 1;
    }
  }

  private applyEventOutcome(outcome: EventExecutionOutcome): void {
    for (const resourceId of outcome.soundResourceIds) this.playSfx(resourceId);
    for (const animation of outcome.animations) {
      this.playTileAnimation(animation.animationKey, animation.tileX, animation.tileY);
    }
    const dialogueText = outcome.dialogues
      .map((dialogue) => (dialogue.speaker ? `${dialogue.speaker}: ${dialogue.text}` : dialogue.text))
      .join('\n');
    const noticeText = outcome.messages.join(' ');
    const errorText = outcome.errors.join(' ');
    if (errorText.length > 0) {
      this.bus.emit('hud:message', { speaker: null, text: errorText, blocking: false });
    }
    if (outcome.teleport) {
      const teleport = outcome.teleport;
      this.teleportPlayer(teleport);
      const afterText = [dialogueText, noticeText].filter((part) => part.length > 0).join('\n');
      if (afterText.length > 0) this.openBlockingDialogue(null, afterText);
      return;
    }
    if (outcome.battleId) {
      const beforeText = [dialogueText, noticeText].filter((part) => part.length > 0).join(' ');
      if (beforeText.length > 0) {
        this.bus.emit('hud:message', { speaker: null, text: beforeText, blocking: false });
      }
      const battleDef = this.project.battles.find((battle) => battle.id === outcome.battleId);
      if (!battleDef) {
        this.openBlockingDialogue(null, `El combate «${outcome.battleId}» no existe en el proyecto.`);
        return;
      }
      const started = startTrainerBattle(this.project, this.rpgState, battleDef);
      if (!started.ok || !started.battle) {
        this.openBlockingDialogue(null, started.error ?? 'No se pudo iniciar el combate.');
        return;
      }
      if (!this.player) return;
      this.activeBattle = started.battle;
      this.virtualDirection = null;
      this.player.body.setVelocity(0, 0);
      this.stopWalking();
      this.bus.emit('rpg:battle', { battle: started.battle });
      return;
    }
    if (dialogueText.length > 0) {
      const firstSpeaker = outcome.dialogues[0]?.speaker ?? null;
      const text = noticeText.length > 0 ? `${dialogueText}\n${noticeText}` : dialogueText;
      this.openBlockingDialogue(firstSpeaker, text);
      return;
    }
    if (noticeText.length > 0) {
      this.bus.emit('hud:message', { speaker: null, text: noticeText, blocking: false });
    }
  }

  private teleportPlayer(teleport: EventTeleport): void {
    if (!this.player) return;
    const target = findMap(this.project, teleport.mapId);
    if (!target) return;
    const mapChanged = this.mapDef?.id !== target.id;
    if (mapChanged) {
      this.loadMap(target);
      this.cameras.main.setBounds(0, 0, target.width * this.tileSize, target.height * this.tileSize);
      if (this.inputEnabled) this.syncMusic();
    }
    const position = tileToPixelCenter(teleport.tileX, teleport.tileY, this.tileSize);
    this.player.setPosition(position.x, position.y);
    this.player.body.reset(position.x, position.y);
    this.player.body.setVelocity(0, 0);
    if (teleport.direction) this.facing = teleport.direction;
    this.player.anims.stop();
    this.player.setFrame(this.idleFrameFor(this.facing));
    this.cameras.main.centerOn(position.x, position.y);
    this.lastTileKey = `${target.id}:${teleport.tileX},${teleport.tileY}`;
    this.lastEncounterTileKey = null;
    if (mapChanged) {
      const questMessages = this.enterMap(target.id);
      const arrival = `Has llegado a ${target.name}.`;
      this.bus.emit('hud:message', {
        speaker: null,
        text: questMessages.length > 0 ? `${arrival} ${questMessages.join(' ')}` : arrival,
        blocking: false,
      });
      this.runMapEvents({ kind: 'map-start' }, target);
    }
  }

  private playTileAnimation(animationKey: string, tileX: number, tileY: number): void {
    const animation = this.project.animations.find((entry) => entry.key === animationKey);
    if (!animation || !this.textures.exists(animation.resourceId)) return;
    if (!this.anims.exists(animationKey)) return;
    const position = tileToPixelCenter(tileX, tileY, this.tileSize);
    const sprite = this.add.sprite(position.x, position.y, animation.resourceId);
    sprite.setDepth(3);
    sprite.play(animationKey);
    const frameRate = animation.frameRate > 0 ? animation.frameRate : 8;
    const duration = Math.max(200, Math.ceil((animation.frames.length / frameRate) * 1000)) + 100;
    this.time.delayedCall(duration, () => {
      if (sprite.active) sprite.destroy();
    });
  }

  /** True si al cambiar de casilla en zona de encuentro sale una criatura salvaje. */
  private checkEncounterStep(): boolean {
    if (!this.player || !this.mapDef) return false;
    const tile = pixelToTile(this.player.x, this.player.y, this.tileSize);
    const key = `${this.mapDef.id}:${tile.x},${tile.y}`;
    if (key === this.lastEncounterTileKey) return false;
    this.lastEncounterTileKey = key;
    const encounters = this.mapDef.encounters ?? [];
    if (encounters.length === 0 || !isEncounterTile(this.mapDef, tile.x, tile.y)) return false;
    if (Math.random() >= ENCOUNTER_STEP_CHANCE) return false;
    const wild = rollEncounter(this.project, this.mapDef, Math.random(), Math.random());
    if (!wild) return false;
    this.startEncounter(wild);
    return true;
  }

  /** Suma pasos recorridos y avanza la eclosión de los huevos. */
  private advanceBreedingBy(_direction: Direction, delta: number): void {
    if (this.rpgState.eggs.length === 0) return;
    const speed = this.project.game.playerSpeed;
    this.breedingPixels += speed * (Math.min(100, Math.max(0, delta)) / 1000);
    if (this.breedingPixels < BREEDING_PIXEL_STEP) return;
    const steps = Math.floor(this.breedingPixels / BREEDING_PIXEL_STEP);
    this.breedingPixels -= steps * BREEDING_PIXEL_STEP;
    const result = advanceBreeding(this.project, this.rpgState, steps);
    if (result.state === this.rpgState) return;
    this.rpgState = result.state;
    this.emitRpgState();
    if (result.messages.length > 0) {
      this.openBlockingDialogue(null, result.messages.join(' '));
    }
  }

  playSaveSfx(): void {
    this.playSfx(this.project.audio.sfxSaveResourceId);
  }

  /** Direccion mantenida desde controles tactiles (null = ninguna). */
  setVirtualDirection(direction: Direction | null): void {
    this.virtualDirection = this.dialogueOpen || !this.inputEnabled ? null : direction;
  }

  /** Pulsacion del boton tactil de interaccion. */
  triggerInteract(): void {
    if (!this.ready || !this.inputEnabled) return;
    this.interact();
  }

  /** Activa o desactiva el juego (p. ej. al abrir la biblioteca): entrada, musica y escala. */
  setInputEnabled(enabled: boolean): void {
    this.inputEnabled = enabled;
    this.virtualDirection = null;
    if (!enabled) {
      if (this.player) {
        this.player.body.setVelocity(0, 0);
        this.stopWalking();
      }
      if (this.music?.isPlaying) this.music.pause();
      return;
    }
    if (this.music) {
      if (this.music.isPaused) this.music.resume();
    } else {
      // La musica pudo quedar pendiente porque el juego arranco en segundo plano.
      this.startMusic?.();
    }
    // El contenedor pudo cambiar de tamano mientras estaba oculto (giro de pantalla).
    this.scale.refresh();
  }

  /** Cierra el dialogo bloqueante actual (tocar el cuadro de texto). */
  dismissDialogue(): void {
    if (!this.dialogueOpen) return;
    this.dialogueOpen = false;
    this.bus.emit('hud:dismiss', { dismissed: true });
  }

  // -------------------------------------------------------------------------
  // Construccion de la escena
  // -------------------------------------------------------------------------

  private createAnimations(): void {
    for (const animation of this.project.animations) {
      if (this.anims.exists(animation.key)) continue;
      const config: Phaser.Types.Animations.Animation = {
        key: animation.key,
        frames: this.anims.generateFrameNumbers(animation.resourceId, { frames: [...animation.frames] }),
        frameRate: animation.frameRate,
        repeat: animation.repeat,
      };
      this.anims.create(config);
    }
  }

  /** Sustituye el mundo actual (capas, NPCs, colisiones y limites) por el del mapa indicado. */
  private loadMap(mapDef: ProjectMap): void {
    const tilesetDef = this.project.tilesets.find((tileset) => tileset.id === mapDef.tilesetId);
    if (!tilesetDef) throw new Error(`No se encontro el tileset "${mapDef.tilesetId}".`);

    for (const collider of this.colliders) collider.destroy();
    this.colliders = [];
    for (const npc of this.npcs) npc.sprite.destroy();
    this.npcs = [];
    for (const layer of this.tilemapLayers) layer.destroy();
    this.tilemapLayers = [];

    this.mapDef = mapDef;
    this.lastEncounterTileKey = null;
    this.lastTileKey = null;
    this.tileSize = tilesetDef.tileWidth;
    this.tilemapLayers = this.createTilemapLayers(mapDef, tilesetDef);
    if (this.player) {
      this.player.setCollideWorldBounds(true);
      for (const layer of this.tilemapLayers) {
        this.colliders.push(this.physics.add.collider(this.player, layer));
      }
    }
    this.physics.world.setBounds(0, 0, mapDef.width * this.tileSize, mapDef.height * this.tileSize);
    this.createNpcs(mapDef);

    const camera = this.cameras.main;
    camera.setBounds(0, 0, mapDef.width * this.tileSize, mapDef.height * this.tileSize);
  }

  private createTilemapLayers(mapDef: ProjectMap, tilesetDef: TilesetDef): Phaser.Tilemaps.TilemapLayer[] {
    if (mapDef.layers.length === 0) throw new Error('El mapa no tiene capas.');
    const layers: Phaser.Tilemaps.TilemapLayer[] = [];
    mapDef.layers.forEach((layerDef, layerIndex) => {
      const data = layerDef.data.map((row) => [...row]);
      const map = this.make.tilemap({
        data,
        tileWidth: tilesetDef.tileWidth,
        tileHeight: tilesetDef.tileHeight,
      });
      const tileset = map.addTilesetImage(
        tilesetDef.id,
        tilesetDef.resourceId,
        tilesetDef.tileWidth,
        tilesetDef.tileHeight,
        0,
        0,
      );
      if (!tileset) throw new Error('No se pudo registrar el tileset en el tilemap.');
      const layer = map.createLayer(0, tileset, 0, 0);
      if (!(layer instanceof Phaser.Tilemaps.TilemapLayer)) {
        throw new Error(`No se pudo crear la capa ${layerIndex} del tilemap.`);
      }
      layer.setDepth(0);
      layer.setCollision([...tilesetDef.collides]);
      layers.push(layer);
    });
    return layers;
  }

  /** Cruza una conexion al pisar el borde del mapa en la direccion indicada. */
  private tryTravel(direction: Direction): boolean {
    if (!this.mapDef || !this.player) return false;
    const tile = pixelToTile(this.player.x, this.player.y, this.tileSize);
    const connection = connectionForExit(this.mapDef, tile.x, tile.y, direction);
    if (!connection) return false;
    this.travelThrough(connection);
    return true;
  }

  private travelThrough(connection: MapConnection): void {
    const target = findMap(this.project, connection.targetMapId);
    if (!target || !this.player) return;
    this.loadMap(target);
    const position = tileToPixelCenter(connection.targetTileX, connection.targetTileY, this.tileSize);
    this.player.setPosition(position.x, position.y);
    this.player.body.reset(position.x, position.y);
    this.player.body.setVelocity(0, 0);
    this.facing = connection.direction;
    this.player.anims.stop();
    this.player.setFrame(this.idleFrameFor(this.facing));
    this.cameras.main.setBounds(0, 0, target.width * this.tileSize, target.height * this.tileSize);
    this.cameras.main.centerOn(position.x, position.y);
    this.lastEncounterTileKey = null;
    this.lastTileKey = `${target.id}:${connection.targetTileX},${connection.targetTileY}`;
    if (this.inputEnabled) this.syncMusic();
    const questMessages = this.enterMap(target.id);
    const arrival = `Has llegado a ${target.name}.`;
    this.bus.emit('hud:message', {
      speaker: null,
      text: questMessages.length > 0 ? `${arrival} ${questMessages.join(' ')}` : arrival,
      blocking: false,
    });
    this.runMapEvents({ kind: 'map-start' }, target);
  }

  private resolveStartState(mapDef: ProjectMap): { x: number; y: number; direction: Direction } {
    const spawn = tileToPixelCenter(mapDef.playerSpawn.tileX, mapDef.playerSpawn.tileY, this.tileSize);
    const fallback = { x: spawn.x, y: spawn.y, direction: mapDef.playerSpawn.direction };

    const save = this.initialSave;
    if (!save || save.mapId !== mapDef.id) return fallback;
    if (this.startMapId !== null && save.mapId !== this.startMapId) return fallback;

    const worldWidth = mapDef.width * this.tileSize;
    const worldHeight = mapDef.height * this.tileSize;
    if (save.player.x < 0 || save.player.y < 0 || save.player.x > worldWidth || save.player.y > worldHeight) {
      return fallback;
    }
    this.flags = { ...save.flags };
    return { x: save.player.x, y: save.player.y, direction: save.player.direction };
  }

  private createPlayer(
    x: number,
    y: number,
    direction: Direction,
  ): Phaser.Types.Physics.Arcade.SpriteWithDynamicBody {
    const player = this.physics.add.sprite(
      x,
      y,
      this.project.player.spriteResourceId,
      this.idleFrameFor(direction),
    );
    player.setDepth(2);
    player.body.setSize(BODY_WIDTH, BODY_HEIGHT, false);
    player.body.setOffset(BODY_OFFSET_X, BODY_OFFSET_Y);
    return player;
  }

  private createNpcs(mapDef: ProjectMap): void {
    for (const npc of mapDef.npcs) {
      const position = tileToPixelCenter(npc.tileX, npc.tileY, this.tileSize);
      const sprite = this.physics.add.sprite(position.x, position.y, npc.spriteResourceId, npc.idleFrame);
      sprite.setDepth(1);
      sprite.setImmovable(true);
      sprite.body.setSize(BODY_WIDTH, BODY_HEIGHT, false);
      sprite.body.setOffset(BODY_OFFSET_X, BODY_OFFSET_Y);
      if (this.player) this.colliders.push(this.physics.add.collider(this.player, sprite));
      this.npcs.push({ def: npc, sprite, lineIndex: 0 });
    }
  }

  private setupCamera(): void {
    const camera = this.cameras.main;
    camera.setBackgroundColor('#0b1016');
    camera.setZoom(this.project.game.zoom);
    if (this.player) camera.startFollow(this.player, true, 0.15, 0.15);
  }

  private setupInput(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) return;
    this.cursors = keyboard.createCursorKeys();
    this.heldKeys = keyboard.addKeys('W,A,S,D,E,SPACE') as HeldKeys;
    // No interceptar estas teclas: la biblioteca tiene buscador y formularios.
    keyboard.removeCapture('W,A,S,D,E,SPACE,UP,DOWN,LEFT,RIGHT');
  }

  private setupAudio(): void {
    const startMusic = (): void => {
      if (!this.inputEnabled) return;
      this.syncMusic();
    };
    this.startMusic = startMusic;

    if (this.sound.locked) {
      this.sound.once(Phaser.Sound.Events.UNLOCKED, startMusic);
    } else {
      startMusic();
    }
  }

  /** Musica efectiva: la del mapa actual si define una, si no la global del proyecto. */
  private desiredMusicId(): string | null {
    const resourceId = this.mapDef?.musicResourceId ?? this.project.audio.musicResourceId;
    return resourceId && resourceId.trim().length > 0 ? resourceId : null;
  }

  private stopMusic(): void {
    if (!this.music) return;
    this.music.stop();
    this.music.destroy();
    this.music = null;
    this.musicId = null;
  }

  /** Ajusta la musica en reproduccion a la del mapa actual (cambia de pista al viajar). */
  private syncMusic(): void {
    const resourceId = this.desiredMusicId();
    if (resourceId === this.musicId) {
      if (this.music?.isPaused) this.music.resume();
      return;
    }
    this.stopMusic();
    if (!resourceId || !this.cache.audio.exists(resourceId)) return;
    this.music = this.sound.add(resourceId, {
      loop: true,
      volume: this.project.audio.musicVolume,
    });
    this.musicId = resourceId;
    this.music.play();
  }

  // -------------------------------------------------------------------------
  // Logica de interaccion
  // -------------------------------------------------------------------------

  private interact(): void {
    // Si hay un dialogo abierto, la misma accion lo cierra.
    if (this.dialogueOpen) {
      this.dismissDialogue();
      return;
    }
    if (!this.player || !this.mapDef) return;

    const playerTile = pixelToTile(this.player.x, this.player.y, this.tileSize);
    const target = facingTile(playerTile.x, playerTile.y, this.facing);

    if (this.runMapEvents({ kind: 'interact', tileX: target.x, tileY: target.y }, this.mapDef)) return;

    const npc = this.npcs.find((instance) => instance.def.tileX === target.x && instance.def.tileY === target.y);
    if (npc) {
      const lines = npc.def.lines;
      const line = lines[npc.lineIndex % lines.length] ?? '';
      npc.lineIndex++;
      this.flags = { ...this.flags, talkedToNpc: true, interactions: this.flags.interactions + 1 };
      this.playSfx(this.project.audio.sfxInteractResourceId);
      const quest = recordQuestEvent(this.project, this.rpgState, {
        kind: 'talk',
        mapId: this.mapDef.id,
        npcId: npc.def.id,
      });
      if (quest.state !== this.rpgState) {
        this.rpgState = quest.state;
        this.emitRpgState();
      }
      const text = quest.messages.length > 0 ? `${line} ${quest.messages.join(' ')}` : line;
      const shop = npc.def.shopId
        ? this.project.shops.find((candidate) => candidate.id === npc.def.shopId)
        : undefined;
      if (shop) {
        this.bus.emit('hud:message', { speaker: npc.def.name, text, blocking: false });
        this.bus.emit('rpg:shop', { shopId: shop.id, npcName: npc.def.name });
        return;
      }
      this.openBlockingDialogue(npc.def.name, text);
      return;
    }

    const sign = this.mapDef.signs.find((candidate) => candidate.tileX === target.x && candidate.tileY === target.y);
    if (sign) {
      this.flags = { ...this.flags, readSign: true, interactions: this.flags.interactions + 1 };
      this.playSfx(this.project.audio.sfxInteractResourceId);
      this.openBlockingDialogue('Cartel', sign.text);
      return;
    }

    // Aviso breve: no bloquea el movimiento y la UI lo oculta solo.
    this.bus.emit('hud:message', {
      speaker: null,
      text: 'No hay nada que examinar aqui.',
      blocking: false,
    });
  }

  private openBlockingDialogue(speaker: string | null, text: string): void {
    this.dialogueOpen = true;
    this.virtualDirection = null;
    if (this.player) {
      this.player.body.setVelocity(0, 0);
      this.stopWalking();
    }
    this.bus.emit('hud:message', { speaker, text, blocking: true });
  }

  private stopWalking(): void {
    if (!this.player) return;
    if (this.player.anims.isPlaying) {
      this.player.anims.stop();
      this.player.setFrame(this.idleFrameFor(this.facing));
    }
  }

  private playSfx(resourceId: string): void {
    if (!this.cache.audio.exists(resourceId)) return;
    this.sound.play(resourceId, { volume: 0.5 });
  }

  private idleFrameFor(direction: Direction): number {
    const animationKey = this.project.player.walkAnimations[direction];
    const animation: AnimationDef | undefined = this.project.animations.find((item) => item.key === animationKey);
    return animation?.frames[0] ?? 0;
  }
}
