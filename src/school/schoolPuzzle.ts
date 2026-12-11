import { getCardDefinition } from '../cards/catalog';
import { applyAction, createGame, getSetCompletionCount, type Action, type GameState } from '../engine';
import scenarios from '../../apps/ios/DealKit/Sources/DealSchool/scenarios.json';

export const schoolScenarios = scenarios;
export type SchoolPuzzle = keyof typeof schoolScenarios;
export const schoolPlayer = 'you';
const rival = 'rival';
const bankCard = 'money_1#1';

function playRent(): Action {
  return { type: 'play_action', playerId: rival, cardId: 'rent_brown_light_blue#1', color: 'light_blue' };
}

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
  const rent = applyAction(board, playRent());
  if (rent.error) throw new Error(rent.error.message);
  const opening = applyAction(rent.state, { type: 'counter_response', playerId: schoolPlayer, useJustSayNo: false });
  if (opening.error) throw new Error(opening.error.message);
  return {
    ...opening.state,
    createdAt: 0,
    updatedAt: 0,
    history: opening.state.history.map((event) => ({ ...event, timestamp: 0 })),
  };
}

export function playSchoolChoice(puzzle: SchoolPuzzle, game: GameState, action: Action) {
  if (action.playerId !== schoolPlayer || action.type !== 'pay_request' || game.pending?.kind !== 'payment') return null;
  const result = applyAction(game, action);
  if (result.error) return { error: result.error.message } as const;
  const you = result.state.players[1];
  const scenario = schoolScenarios[puzzle];
  return {
    game: result.state,
    why: getSetCompletionCount(you) > 0 ? scenario.keptSet : scenario.lostSet,
  } as const;
}

export function schoolPayableCards(game: GameState) {
  const you = game.players[1];
  return [...you.bank, ...Object.values(you.properties).flat().map((card) => card.cardId)]
    .sort((a, b) => getCardDefinition(b).value - getCardDefinition(a).value || a.localeCompare(b));
}
