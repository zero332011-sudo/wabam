const copy = value => JSON.parse(JSON.stringify(value));

function cleanPlayers(players, count = 2) {
  if (!Array.isArray(players) || players.length !== count) throw new Error('this game needs exactly ' + count + ' players');
  const cleaned = players.map(player => ({
    peerId: String(player?.peerId || ''),
    name: String(player?.name || 'لاعب').trim().slice(0, 32) || 'لاعب'
  }));
  if (cleaned.some(player => !player.peerId) || new Set(cleaned.map(player => player.peerId)).size !== count) {
    throw new Error('players must have unique peer IDs');
  }
  return cleaned;
}

function requireState(state, gameType) {
  if (!state || state.gameType !== gameType || state.status !== 'playing' || !Array.isArray(state.players)) {
    throw new Error('game is not active');
  }
  return copy(state);
}

function requireTurn(state, peerId) {
  const index = state.players.findIndex(player => player.peerId === peerId);
  if (index < 0) throw new Error('peer is not a player in this game');
  if (index !== state.turnIndex) throw new Error('not this player\'s turn');
  return index;
}

const XO_LINES = [
  [0,1,2],[3,4,5],[6,7,8],
  [0,3,6],[1,4,7],[2,5,8],
  [0,4,8],[2,4,6]
];

export function createXOGame(players) {
  const clean = cleanPlayers(players);
  return {
    gameType: 'xo',
    status: 'playing',
    players: clean.map((player, index) => ({ ...player, mark: index === 0 ? 'X' : 'O' })),
    board: Array(9).fill(''),
    turnIndex: 0,
    winnerPeerId: null,
    draw: false,
    history: [],
    revision: 1
  };
}

export function applyXOAction(state, peerId, action) {
  const next = requireState(state, 'xo');
  const playerIndex = requireTurn(next, peerId);
  if (!action || action.type !== 'move' || !Number.isInteger(action.cell) || action.cell < 0 || action.cell > 8) {
    throw new Error('invalid XO move');
  }
  if (next.board[action.cell]) throw new Error('cell is already occupied');
  const player = next.players[playerIndex];
  next.board[action.cell] = player.mark;
  next.history.push({ peerId, mark: player.mark, cell: action.cell });
  const won = XO_LINES.some(line => line.every(cell => next.board[cell] === player.mark));
  if (won) {
    next.status = 'finished';
    next.winnerPeerId = peerId;
  } else if (next.board.every(Boolean)) {
    next.status = 'finished';
    next.draw = true;
  } else {
    next.turnIndex = (playerIndex + 1) % next.players.length;
  }
  next.revision += 1;
  return next;
}

export function createDuelGame(players) {
  return {
    gameType: 'duel',
    status: 'playing',
    players: cleanPlayers(players).map(player => ({ ...player, hp: 100, energy: 2, shield: 0 })),
    turnIndex: 0,
    round: 1,
    winnerPeerId: null,
    history: [],
    revision: 1
  };
}

export function applyDuelAction(state, peerId, action) {
  const next = requireState(state, 'duel');
  const index = requireTurn(next, peerId);
  if (!action || !['attack','defend','heal','special','pass'].includes(action.type)) throw new Error('invalid duel action');
  const player = next.players[index];
  const target = next.players[1 - index];
  let detail = { type: action.type, actor: player.name, target: target.name };
  if (action.type === 'attack') {
    const damage = Math.max(4, 20 - target.shield);
    target.shield = 0;
    target.hp = Math.max(0, target.hp - damage);
    detail.damage = damage;
  } else if (action.type === 'defend') {
    player.shield = Math.min(30, player.shield + 15);
    detail.shield = player.shield;
  } else if (action.type === 'heal') {
    if (player.energy < 1) throw new Error('not enough energy to heal');
    player.energy -= 1;
    const before = player.hp;
    player.hp = Math.min(100, player.hp + 18);
    detail.healed = player.hp - before;
  } else if (action.type === 'special') {
    if (player.energy < 2) throw new Error('not enough energy for a special attack');
    player.energy -= 2;
    target.hp = Math.max(0, target.hp - 35);
    target.shield = 0;
    detail.damage = 35;
  }
  next.history.push({ ...detail, round: next.round });
  if (target.hp <= 0) {
    next.status = 'finished';
    next.winnerPeerId = peerId;
  } else {
    next.turnIndex = 1 - index;
    next.round += index === 1 ? 1 : 0;
    next.players[next.turnIndex].energy = Math.min(3, next.players[next.turnIndex].energy + 1);
  }
  next.revision += 1;
  return next;
}

const YUGIOH_STARTER_DECK = [
  { id: 'flame-dragon', name: 'تنين اللهب', kind: 'monster', attack: 2400, defense: 1800 },
  { id: 'shadow-mage', name: 'ساحر الظلال', kind: 'monster', attack: 2000, defense: 1700 },
  { id: 'iron-guardian', name: 'حارس الحديد', kind: 'monster', attack: 1500, defense: 2100 },
  { id: 'wind-hawk', name: 'صقر الرياح', kind: 'monster', attack: 1700, defense: 1200 },
  { id: 'light-knight', name: 'فارس النور', kind: 'monster', attack: 1800, defense: 1500 },
  { id: 'stone-golem', name: 'عملاق الحجر', kind: 'monster', attack: 1300, defense: 2200 },
  { id: 'life-potion', name: 'جرعة الحياة', kind: 'spell', effect: 'heal', value: 500 },
  { id: 'fireball', name: 'كرة اللهب', kind: 'spell', effect: 'damage', value: 500 },
  { id: 'power-rune', name: 'تعويذة القوة', kind: 'spell', effect: 'boost', value: 400 },
  { id: 'mirror-trap', name: 'فخ المرآة', kind: 'trap' }
];

function makeStarterDeck() {
  const sequence = [
    YUGIOH_STARTER_DECK[0], YUGIOH_STARTER_DECK[6], YUGIOH_STARTER_DECK[1],
    YUGIOH_STARTER_DECK[2], YUGIOH_STARTER_DECK[9], YUGIOH_STARTER_DECK[3],
    YUGIOH_STARTER_DECK[7], YUGIOH_STARTER_DECK[4], YUGIOH_STARTER_DECK[5],
    YUGIOH_STARTER_DECK[8]
  ];
  return [...sequence, ...sequence, ...sequence].map((card, index) => ({ ...card, instanceId: String(index + 1) }));
}

export function createYugiohGame(players) {
  const clean = cleanPlayers(players);
  const statePlayers = clean.map(player => {
    const deck = makeStarterDeck();
    return {
      ...player,
      lifePoints: 8000,
      deck,
      hand: deck.splice(0, 5),
      field: [],
      graveyard: [],
      hasSummoned: false
    };
  });
  return {
    gameType: 'yugioh',
    status: 'playing',
    players: statePlayers,
    turnIndex: 0,
    winnerPeerId: null,
    nextInstanceId: 100,
    history: [],
    revision: 1
  };
}

export function getMultiplayerRoomGameView(state, peerId) {
  if (!state || !['xo','duel','yugioh'].includes(state.gameType)) return state ? copy(state) : null;
  const view = copy(state);
  if (view.gameType === 'yugioh') {
    view.players = view.players.map(player => ({
      peerId: player.peerId,
      name: player.name,
      lifePoints: player.lifePoints,
      hand: player.peerId === peerId ? player.hand : [],
      handCount: player.hand.length,
      deckCount: player.deck.length,
      field: player.field.map(card => card.faceDown && player.peerId !== peerId
        ? { instanceId: card.instanceId, kind: 'trap', faceDown: true, attacked: true }
        : card),
      graveyardCount: player.graveyard.length,
      hasSummoned: player.hasSummoned
    }));
    delete view.nextInstanceId;
  }
  return view;
}

export function applyYugiohAction(state, peerId, action) {
  const next = requireState(state, 'yugioh');
  const index = requireTurn(next, peerId);
  if (!action || typeof action !== 'object' || typeof action.type !== 'string') throw new Error('invalid card duel action');
  const player = next.players[index];
  const opponent = next.players[1 - index];
  const cardIndex = Number(action.cardIndex);
  const finishIfNeeded = () => {
    if (opponent.lifePoints <= 0) {
      next.status = 'finished';
      next.winnerPeerId = peerId;
    } else if (player.lifePoints <= 0) {
      next.status = 'finished';
      next.winnerPeerId = opponent.peerId;
    }
  };

  if (action.type === 'summon') {
    if (player.hasSummoned) throw new Error('you already summoned a monster this turn');
    if (player.field.length >= 5) throw new Error('monster field is full');
    if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= player.hand.length) throw new Error('invalid hand card');
    const card = player.hand[cardIndex];
    if (card.kind !== 'monster') throw new Error('only monster cards can be summoned');
    player.hand.splice(cardIndex, 1);
    player.field.push({ ...card, instanceId: String(++next.nextInstanceId), attacked: false });
    player.hasSummoned = true;
    next.history.push({ peerId, type: 'summon', cardName: card.name });
  } else if (action.type === 'spell') {
    if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= player.hand.length) throw new Error('invalid hand card');
    const card = player.hand[cardIndex];
    if (card.kind !== 'spell') throw new Error('this card is not a spell');
    player.hand.splice(cardIndex, 1);
    player.graveyard.push(card);
    if (card.effect === 'heal') player.lifePoints = Math.min(8000, player.lifePoints + card.value);
    else if (card.effect === 'damage') opponent.lifePoints = Math.max(0, opponent.lifePoints - card.value);
    else if (card.effect === 'boost') {
      const monsterIndex = Number(action.monsterIndex);
      if (!Number.isInteger(monsterIndex) || !player.field[monsterIndex]) throw new Error('choose one of your monsters first');
      player.field[monsterIndex].attack += card.value;
    }
    next.history.push({ peerId, type: 'spell', cardName: card.name });
    finishIfNeeded();
  } else if (action.type === 'set') {
    if (player.field.length >= 5) throw new Error('monster field is full');
    if (!Number.isInteger(cardIndex) || cardIndex < 0 || cardIndex >= player.hand.length) throw new Error('invalid hand card');
    const card = player.hand[cardIndex];
    if (card.kind !== 'trap') throw new Error('only trap cards can be set');
    player.hand.splice(cardIndex, 1);
    player.field.push({ ...card, instanceId: String(++next.nextInstanceId), faceDown: true, attacked: true });
    next.history.push({ peerId, type: 'set', cardName: 'بطاقة مقلوبة' });
  } else if (action.type === 'attack') {
    const attackerIndex = Number(action.attackerIndex);
    const attacker = player.field[attackerIndex];
    if (!Number.isInteger(attackerIndex) || !attacker || attacker.attacked) throw new Error('choose an available monster to attack');
    const trapIndex = opponent.field.findIndex(card => card.kind === 'trap' && card.faceDown);
    if (trapIndex >= 0) {
      opponent.field.splice(trapIndex, 1);
      player.field.splice(attackerIndex, 1);
      next.history.push({ peerId: opponent.peerId, type: 'trap', cardName: 'فخ المرآة' });
    } else if (opponent.field.length) {
      const targetIndex = Number(action.targetIndex);
      const target = opponent.field[targetIndex];
      if (!Number.isInteger(targetIndex) || !target) throw new Error('choose an opposing monster to attack');
      if (attacker.attack > target.attack) {
        opponent.field.splice(targetIndex, 1);
        opponent.lifePoints = Math.max(0, opponent.lifePoints - (attacker.attack - target.attack));
      } else if (attacker.attack < target.attack) {
        player.field.splice(attackerIndex, 1);
        player.lifePoints = Math.max(0, player.lifePoints - (target.attack - attacker.attack));
      } else {
        opponent.field.splice(targetIndex, 1);
        player.field.splice(attackerIndex, 1);
      }
    } else {
      opponent.lifePoints = Math.max(0, opponent.lifePoints - attacker.attack);
    }
    if (player.field.includes(attacker)) attacker.attacked = true;
    next.history.push({ peerId, type: 'attack', cardName: attacker.name });
    finishIfNeeded();
  } else if (action.type === 'end-turn') {
    next.turnIndex = 1 - index;
    const nextPlayer = next.players[next.turnIndex];
    nextPlayer.hasSummoned = false;
    nextPlayer.field.forEach(card => { card.attacked = false; });
    if (nextPlayer.deck.length) nextPlayer.hand.push(nextPlayer.deck.shift());
    else {
      next.status = 'finished';
      next.winnerPeerId = player.peerId;
    }
    next.history.push({ peerId, type: 'end-turn' });
  } else {
    throw new Error('unknown card duel action');
  }

  next.revision += 1;
  return next;
}
