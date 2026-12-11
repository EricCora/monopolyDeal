import { getCardDefinition } from '../cards/catalog';
import { applyAction, createGame, getLegalActions, getNextPrompt, getSetCompletionCount, type Action, type GameState } from '../engine';
import scenarios from '../../apps/ios/DealKit/Sources/DealSchool/scenarios.json';

export const schoolScenarios = scenarios;
export type SchoolPuzzle = keyof typeof schoolScenarios;
export const schoolPlayer = 'you';
const rival = 'rival';
const bankCard = 'money_1#1';

function scriptedMove(game: GameState, matches: (action: Action) => boolean): GameState {
  const move = getLegalActions(game, getNextPrompt(game).playerId).find(({ action }) => matches(action));
  if (!move) throw new Error('Table School scripted move is missing.');
  const result = applyAction(game, move.action);
  if (result.error) throw new Error(result.error.message);
  return result.state;
}

const accept = (action: Action) => action.type === 'counter_response' && !action.useJustSayNo;

export function openSchoolPuzzle(puzzle: SchoolPuzzle): GameState {
  const scenario = schoolScenarios[puzzle];
  const board = createGame({ seed: 1, players: [{ id: rival, name: 'Rival' }, { id: schoolPlayer, name: 'You' }] });
  const allCards = [...board.drawPile, ...board.players.flatMap((player) => player.hand)];
  const [opponent, you] = board.players;
  opponent.hand = [...scenario.rivalHand];
  you.hand = [...scenario.yourHand];
  you.bank = [bankCard];
  you.properties.brown = ['brown_1#1', 'brown_1#2'].map((cardId) => ({ cardId, assignedColor: 'brown' }));
  opponent.properties.light_blue = [{ cardId: 'light_blue_1#1', assignedColor: 'light_blue' }];
  const used = [...opponent.hand, ...you.hand, ...you.bank, ...you.properties.brown.map((card) => card.cardId), 'light_blue_1#1'];
  board.drawPile = allCards.filter((id) => !used.includes(id)).sort();
  board.turn.phase = 'action';
  const rent = scriptedMove(board, (action) => action.type === 'play_action'
    && action.cardId === 'rent_brown_light_blue#1' && action.color === 'light_blue');
  const opening = puzzle === 'rent' ? scriptedMove(rent, accept) : rent;
  return {
    ...opening,
    createdAt: 0,
    updatedAt: 0,
    history: opening.history.map((event) => ({ ...event, timestamp: 0 })),
  };
}

export function playSchoolChoice(puzzle: SchoolPuzzle, game: GameState, action: Action) {
  if (action.playerId !== schoolPlayer) return null;
  if (puzzle === 'rent') {
    if (action.type !== 'pay_request' || game.pending?.kind !== 'payment') return null;
  } else if (action.type !== 'counter_response' || game.pending?.kind !== 'counter'
    || game.pending.payload.actionCardId !== 'rent_brown_light_blue#1'
    || !getLegalActions(game, schoolPlayer).some(({ action: legal }) => legal.type === 'counter_response'
      && legal.useJustSayNo === action.useJustSayNo && legal.cardId === action.cardId)) {
    return null;
  }
  const result = applyAction(game, action);
  if (result.error) return { error: result.error.message } as const;
  const resolved = action.type === 'counter_response' ? finishCounterPuzzle(result.state, action.useJustSayNo) : result.state;
  const you = resolved.players[1];
  const scenario = schoolScenarios[puzzle];
  return {
    game: resolved,
    why: getSetCompletionCount(you) > 0 ? scenario.keptSet : scenario.lostSet,
  } as const;
}

function finishCounterPuzzle(game: GameState, spentCounter: boolean): GameState {
  // Take the straightforward bank payment if the player let rent through.
  const afterRent = spentCounter
    ? scriptedMove(game, accept)
    : scriptedMove(game, (action) => action.type === 'pay_request' && action.cards.length === 1 && action.cards[0] === bankCard);
  const attack = scriptedMove(afterRent, (action) => action.type === 'play_action'
    && action.cardId === 'deal_breaker#1' && action.targetPlayerId === schoolPlayer);
  if (spentCounter) {
    const allowed = scriptedMove(attack, accept);
    return scriptedMove(allowed, (action) => action.type === 'deal_breaker_pick' && action.color === 'brown');
  }
  const countered = scriptedMove(attack, (action) => action.type === 'counter_response' && action.useJustSayNo);
  return scriptedMove(countered, accept);
}

export function schoolPayableCards(game: GameState) {
  const you = game.players[1];
  return [...you.bank, ...Object.values(you.properties).flat().map((card) => card.cardId)]
    .sort((a, b) => getCardDefinition(a).value - getCardDefinition(b).value || a.localeCompare(b));
}
