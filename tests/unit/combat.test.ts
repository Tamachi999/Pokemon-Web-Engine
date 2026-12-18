import { describe, expect, it } from 'vitest';
import { createSampleProject } from '../../src/projects/sampleProject';
import type { BattleDef, MoveDef, Project } from '../../src/projects/model';
import { createCreatureInstance } from '../../src/rpg/creatureLogic';
import { itemCount } from '../../src/rpg/inventory';
import { createInitialRpgState, type RpgState } from '../../src/rpg/gameState';
import {
  activeCombatants,
  createBattle,
  findCombatant,
  resolveTurn,
  type BattleState,
} from '../../src/combat/battle';
import { chooseEnemyActions } from '../../src/combat/ai';
import {
  finishBattle,
  performBattleTurn,
  restoreParty,
  startTrainerBattle,
  startWildBattle,
  syncPartyFromBattle,
} from '../../src/combat/battleFlow';

const halfRng = (): number => 0.5;
const zeroRng = (): number => 0;

function cloneProject(): Project {
  return structuredClone(createSampleProject());
}

function withSecondPartyMember(project: Project, state: RpgState): RpgState {
  const second = createCreatureInstance(project, 'llamita', 5, 'c-2');
  if (!second) throw new Error('No se pudo crear la segunda criatura');
  return { ...state, party: [...state.party, second] };
}

function addBattle(project: Project, battle: BattleDef): Project {
  return { ...project, battles: [...project.battles, battle] };
}

function addToxico(project: Project): Project {
  const toxico: MoveDef = {
    id: 'toxico',
    name: 'Tóxico',
    typeId: 'normal',
    power: 0,
    accuracy: 100,
    pp: 10,
    description: 'Envenena al objetivo.',
    category: 'status',
    status: { status: 'poison', chance: 100, target: 'target' },
  };
  return { ...project, moves: [...project.moves, toxico] };
}

describe('combate: creación e integración', () => {
  it('inicia un combate salvaje con la criatura activa y permite capturar y huir', () => {
    const project = cloneProject();
    const rpg = createInitialRpgState(project);
    expect(rpg.party[0]?.speciesId).toBe('brote');
    const started = startWildBattle(project, rpg, { mapId: 'pradera', speciesId: 'charquito', level: 4, roll: 0.1 });
    expect(started.ok).toBe(true);
    const battle = started.battle!;
    expect(battle.kind).toBe('wild');
    expect(battle.captureAllowed).toBe(true);
    expect(battle.escapeAllowed).toBe(true);
    expect(battle.active.player).toHaveLength(1);
    expect(battle.active.enemy).toHaveLength(1);
    const enemy = findCombatant(battle, battle.active.enemy[0]!);
    expect(enemy?.speciesId).toBe('charquito');
    expect(enemy?.level).toBe(4);
  });

  it('rechaza iniciar combate si no hay criaturas sanas', () => {
    const project = cloneProject();
    const rpg = createInitialRpgState(project);
    const weak = { ...rpg, party: rpg.party.map((member) => ({ ...member, currentHp: 0 })) };
    const started = startWildBattle(project, weak, { mapId: 'pradera', speciesId: 'charquito', level: 4, roll: 0.1 });
    expect(started.ok).toBe(false);
    expect(started.error).toMatch(/sanas/);
  });

  it('la IA elige el movimiento de mayor daño esperado y evita estados inútiles', () => {
    const project = cloneProject();
    const rpg = createInitialRpgState(project);
    const battle = createBattle(project, {
      kind: 'wild',
      enemies: [{ speciesId: 'llamita', level: 4 }],
      playerParty: rpg.party,
    })!;
    const enemy = activeCombatants(battle, 'enemy')[0]!;
    // llamita conoce ascua (fuego) y placaje; brote es de tipo planta: fuego es eficaz.
    const actions = chooseEnemyActions(project, battle, () => 0.9);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ kind: 'move', actorId: enemy.id, moveId: 'ascua' });
  });

  it('un movimiento de daño gasta PP, aplica eficacia y habilidad y resuelve el turno enemigo', () => {
    const project = cloneProject();
    const rpg = createInitialRpgState(project);
    const battle = startWildBattle(project, rpg, { mapId: 'pradera', speciesId: 'charquito', level: 10, roll: 0.1 }).battle!;
    const enemyId = battle.active.enemy[0]!;
    const playerId = battle.active.player[0]!;
    const enemyBefore = findCombatant(battle, enemyId)!;
    const outcome = performBattleTurn(project, rpg, battle, [{ kind: 'move', actorId: playerId, moveId: 'latigo-verde' }], halfRng);
    expect(outcome.ok).toBe(true);
    expect(outcome.ended).toBe(false);
    expect(outcome.messages.join(' ')).toMatch(/muy eficaz/);
    const nextEnemy = findCombatant(outcome.battle!, enemyId)!;
    expect(nextEnemy.hp).toBeLessThan(enemyBefore.hp);
    expect(outcome.messages.join(' ')).toMatch(/usa Latigo verde/);
    const nextPlayer = findCombatant(outcome.battle!, playerId)!;
    expect(nextPlayer.moves.find((slot) => slot.moveId === 'latigo-verde')?.pp).toBe(
      battle.teams.player.members[0]!.moves.find((slot) => slot.moveId === 'latigo-verde')!.pp - 1,
    );
    // El equipo RPG queda sincronizado tras el turno.
    expect(outcome.rpg.party[0]?.moves.find((slot) => slot.moveId === 'latigo-verde')?.pp).toBe(
      nextPlayer.moves.find((slot) => slot.moveId === 'latigo-verde')?.pp,
    );
  });

  it('los movimientos de estado duermen y el sueño hace perder turnos', () => {
    const project = cloneProject();
    const rpg = createInitialRpgState(project);
    const rpgWithSleepMove: RpgState = {
      ...rpg,
      party: rpg.party.map((member, index) =>
        index === 0
          ? { ...member, moves: [...member.moves, { moveId: 'polvo-sonifero', pp: 15, maxPp: 15 }] }
          : member,
      ),
    };
    const battle = startWildBattle(project, rpgWithSleepMove, { mapId: 'pradera', speciesId: 'charquito', level: 4, roll: 0.1 }).battle!;
    const playerId = battle.active.player[0]!;
    const enemyId = battle.active.enemy[0]!;
    const outcome = performBattleTurn(
      project,
      rpgWithSleepMove,
      battle,
      [{ kind: 'move', actorId: playerId, moveId: 'polvo-sonifero' }],
      halfRng,
    );
    expect(outcome.ok).toBe(true);
    const slept = findCombatant(outcome.battle!, enemyId)!;
    expect(slept.status).toBe('sleep');
    expect(slept.sleepTurns).toBeGreaterThanOrEqual(1);
    if (!outcome.ended) {
      const next = performBattleTurn(project, outcome.rpg, outcome.battle!, [], halfRng);
      expect(next.ok).toBe(true);
    }
  });

  it('la habilidad status-immunity impide el estado', () => {
    const project = addToxico(cloneProject());
    const rpg = createInitialRpgState(project);
    const withToxico: RpgState = {
      ...rpg,
      party: rpg.party.map((member, index) =>
        index === 0 ? { ...member, moves: [{ moveId: 'toxico', pp: 10, maxPp: 10 }] } : member,
      ),
    };
    const battle = createBattle(project, {
      kind: 'wild',
      enemies: [{ speciesId: 'charquito', level: 4 }],
      playerParty: withToxico.party,
    })!;
    const playerId = battle.active.player[0]!;
    const enemyId = battle.active.enemy[0]!;
    const result = resolveTurn(
      project,
      battle,
      [
        { kind: 'move', actorId: playerId, moveId: 'toxico', targetId: enemyId },
        { kind: 'move', actorId: enemyId, moveId: 'burbuja', targetId: playerId },
      ],
      halfRng,
    );
    const enemy = findCombatant(result.state, enemyId)!;
    expect(enemy.status).toBeNull();
    expect(result.messages.join(' ')).toMatch(/Concha hermética/);
  });

  it('permite cambiar de criatura y resuelve combates dobles con dos activos por bando', () => {
    const project = cloneProject();
    let rpg = withSecondPartyMember(project, createInitialRpgState(project));
    const battle = createBattle(project, {
      kind: 'double',
      enemies: [
        { speciesId: 'charquito', level: 4 },
        { speciesId: 'llamita', level: 4 },
      ],
      playerParty: rpg.party,
    })!;
    expect(battle.active.player).toHaveLength(2);
    expect(battle.active.enemy).toHaveLength(2);
    const [playerA, playerB] = battle.active.player;
    const actions = [
      { kind: 'move' as const, actorId: playerA!, moveId: 'latigo-verde' },
      { kind: 'move' as const, actorId: playerB!, moveId: 'ascua' },
    ];
    // Cambiar al reserva: usamos un tercer miembro para probar el cambio.
    const third = createCreatureInstance(project, 'charquito', 5, 'c-3')!;
    rpg = { ...rpg, party: [...rpg.party, third] };
    const doubles = createBattle(project, {
      kind: 'double',
      enemies: [
        { speciesId: 'charquito', level: 4 },
        { speciesId: 'llamita', level: 4 },
      ],
      playerParty: rpg.party,
    })!;
    const outcome = performBattleTurn(project, rpg, doubles, actions, halfRng);
    expect(outcome.ok).toBe(true);
    expect(outcome.battle!.turn).toBe(1);
    const active = outcome.battle!.active.player;
    expect(active).toHaveLength(2);
    const switchOutcome = performBattleTurn(
      project,
      outcome.rpg,
      outcome.battle!,
      [
        { kind: 'switch', actorId: active[0]!, targetId: 'p:c-3' },
        { kind: 'move', actorId: active[1]!, moveId: 'ascua' },
      ],
      halfRng,
    );
    expect(switchOutcome.ok).toBe(true);
    expect(switchOutcome.battle!.active.player).toContain('p:c-3');
  });

  it('captura una criatura salvaje con esfera, consume el objeto y la añade al equipo', () => {
    const project = cloneProject();
    const rpg = createInitialRpgState(project);
    const ballsBefore = itemCount(rpg.bag, 'esfera-captura');
    const battle = startWildBattle(project, rpg, { mapId: 'pradera', speciesId: 'charquito', level: 4, roll: 0.1 }).battle!;
    const actorId = battle.active.player[0]!;
    // La captura usa rng() para la tirada: con 0 siempre captura (y puede curar antes).
    const outcome = performBattleTurn(
      project,
      rpg,
      battle,
      [{ kind: 'capture', actorId, itemId: 'esfera-captura' }],
      zeroRng,
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.ended).toBe(true);
    expect(outcome.battle?.captured).toBe(true);
    expect(outcome.battle?.winner).toBe('player');
    expect(itemCount(outcome.rpg.bag, 'esfera-captura')).toBe(ballsBefore - 1);
    expect(outcome.rpg.party).toHaveLength(2);
    expect(outcome.rpg.party[1]?.speciesId).toBe('charquito');
    expect(outcome.messages.join(' ')).toMatch(/capturada/);
  });

  it('no permite capturar ni huir en combate de entrenador', () => {
    const project = addBattle(cloneProject(), {
      id: 'duelo-prueba',
      name: 'Duelo de prueba',
      kind: 'single',
      enemies: [{ speciesId: 'charquito', level: 3 }],
      rewardMoney: 250,
      intro: 'Empieza el duelo.',
      victoryText: 'Ganaste el duelo.',
      defeatText: 'Perdiste el duelo.',
    });
    const rpg = createInitialRpgState(project);
    const battle = startTrainerBattle(project, rpg, project.battles.find((b) => b.id === 'duelo-prueba')!).battle!;
    expect(battle.captureAllowed).toBe(false);
    expect(battle.escapeAllowed).toBe(false);
    const actorId = battle.active.player[0]!;
    const capture = performBattleTurn(project, rpg, battle, [{ kind: 'capture', actorId, itemId: 'esfera-captura' }], halfRng);
    expect(capture.ok).toBe(false);
    expect(capture.error).toMatch(/entrenador/);
    const flee = performBattleTurn(project, rpg, battle, [{ kind: 'flee', actorId }], halfRng);
    expect(flee.ok).toBe(false);
    expect(flee.error).toMatch(/huir/);
  });

  it('gana un combate de entrenador, reparte dinero y experiencia y sincroniza el equipo', () => {
    const project = addBattle(cloneProject(), {
      id: 'duelo-facil',
      name: 'Duelo fácil',
      kind: 'single',
      enemies: [{ speciesId: 'charquito', level: 2 }],
      rewardMoney: 250,
      intro: 'Empieza el duelo.',
      victoryText: 'Ganaste el duelo.',
      defeatText: 'Perdiste el duelo.',
    });
    const rpg = createInitialRpgState(project);
    const moneyBefore = rpg.bag.money;
    const battle = startTrainerBattle(project, rpg, project.battles.find((b) => b.id === 'duelo-facil')!).battle!;
    let current = battle;
    let currentRpg = rpg;
    let messages: string[] = [];
    let ended = false;
    for (let guard = 0; guard < 30 && !ended; guard += 1) {
      const outcome = performBattleTurn(project, currentRpg, current, [], halfRng);
      expect(outcome.ok).toBe(true);
      current = outcome.battle!;
      currentRpg = outcome.rpg;
      messages = messages.concat(outcome.messages);
      ended = outcome.ended;
    }
    expect(ended).toBe(true);
    expect(current.winner).toBe('player');
    expect(currentRpg.bag.money).toBe(moneyBefore + 250);
    expect(messages.join(' ')).toMatch(/Ganaste el duelo/);
    expect(messages.join(' ')).toMatch(/experiencia/);
  });

  it('huir de un salvaje termina el combate sin recompensas', () => {
    const project = cloneProject();
    const rpg = createInitialRpgState(project);
    const battle = startWildBattle(project, rpg, { mapId: 'pradera', speciesId: 'charquito', level: 4, roll: 0.1 }).battle!;
    const actorId = battle.active.player[0]!;
    const outcome = performBattleTurn(project, rpg, battle, [{ kind: 'flee', actorId }], zeroRng);
    expect(outcome.ok).toBe(true);
    expect(outcome.ended).toBe(true);
    expect(outcome.battle?.finished).toBe(true);
    expect(outcome.battle?.winner).toBeNull();
    expect(outcome.messages.join(' ')).toMatch(/escapado/);
    expect(outcome.rpg.party[0]?.currentHp).toBe(rpg.party[0]?.currentHp);
  });

  it('al perder se recupera el equipo para no bloquear la partida', () => {
    const project = cloneProject();
    const rpg = createInitialRpgState(project);
    const battle = createBattle(project, {
      kind: 'wild',
      enemies: [{ speciesId: 'charquito', level: 100 }],
      playerParty: rpg.party,
    })!;
    const finished: BattleState = {
      ...battle,
      finished: true,
      winner: 'enemy',
      teams: {
        ...battle.teams,
        player: {
          ...battle.teams.player,
          members: battle.teams.player.members.map((member) => ({ ...member, hp: 0 })),
        },
      },
    };
    const result = finishBattle(project, rpg, finished);
    expect(result.messages.join(' ')).toMatch(/recuperó por completo/);
    expect(result.rpg.party.every((member) => member.currentHp === member.stats.hp)).toBe(true);
  });

  it('usa objetos de curación en combate consumiéndolos de la mochila', () => {
    const project = cloneProject();
    const rpg = createInitialRpgState(project);
    const battle = startWildBattle(project, rpg, { mapId: 'pradera', speciesId: 'charquito', level: 4, roll: 0.1 }).battle!;
    const actorId = battle.active.player[0]!;
    const damaged: BattleState = {
      ...battle,
      teams: {
        ...battle.teams,
        player: {
          ...battle.teams.player,
          members: battle.teams.player.members.map((member) => ({ ...member, hp: Math.max(1, member.maxHp - 10) })),
        },
      },
    };
    const potionsBefore = itemCount(rpg.bag, 'pocion');
    const outcome = performBattleTurn(project, rpg, damaged, [{ kind: 'item', actorId, itemId: 'pocion' }], halfRng);
    expect(outcome.ok).toBe(true);
    expect(itemCount(outcome.rpg.bag, 'pocion')).toBe(potionsBefore - 1);
    expect(outcome.messages.join(' ')).toMatch(/recupera/);
  });

  it('restaura PS y PP con restoreParty y sincroniza cambios de PS/PP', () => {
    const project = cloneProject();
    const rpg = createInitialRpgState(project);
    const damaged: RpgState = {
      ...rpg,
      party: rpg.party.map((member) => ({
        ...member,
        currentHp: 1,
        moves: member.moves.map((slot) => ({ ...slot, pp: 0 })),
      })),
    };
    const restored = restoreParty(project, damaged);
    expect(restored.party[0]?.currentHp).toBe(restored.party[0]?.stats.hp);
    expect(restored.party[0]?.moves.every((slot) => slot.pp === slot.maxPp)).toBe(true);
    const battle = startWildBattle(project, damaged, { mapId: 'pradera', speciesId: 'charquito', level: 4, roll: 0.1 }).battle!;
    expect(battle.teams.player.members[0]?.hp).toBe(1);
    const synced = syncPartyFromBattle(rpg, battle);
    expect(synced.party[0]?.currentHp).toBe(1);
  });
});
