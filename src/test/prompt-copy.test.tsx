import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { applyAction, createGame, getLegalActions } from '../engine/game';
import type { GameState } from '../engine/types';
import type { PropertyColor } from '../cards/catalog';
import { counterCopy, lossLine } from '../ui/table/promptCopy';
import { PromptPanel } from '../ui/table/PromptPanel';

// The same cases as DealKit's PromptCopyTests, so both platforms say the same thing.
type Table = Partial<Record<PropertyColor, string[]>>;

function table(attacker: Table, target: Table, hands: [string[], string[]], variant: 'classic' | 'no_mercy' = 'classic'): GameState {
  const game = createGame({ seed: 13, variant, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'House Bot' }] });
  game.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
  game.currentPlayerIndex = 0;
  [attacker, target].forEach((lanes, seat) => {
    for (const [color, ids] of Object.entries(lanes) as [PropertyColor, string[]][]) {
      game.players[seat].properties[color] = ids.map((cardId) => ({ cardId, assignedColor: color }));
    }
    game.players[seat].hand = hands[seat];
  });
  return game;
}

function play(game: GameState, cardId: string): GameState {
  const result = applyAction(game, { type: 'play_action', playerId: 'p1', cardId, targetPlayerId: 'p2' });
  expect(result.error).toBeUndefined();
  return result.state;
}

function sayNo(game: GameState, playerId: string): GameState {
  const action = getLegalActions(game, playerId).find((item) => item.action.type === 'counter_response' && item.action.useJustSayNo)!;
  return applyAction(game, action.action).state;
}

function copy(game: GameState, viewerId: string) {
  if (game.pending?.kind !== 'counter') throw new Error('no counter');
  return counterCopy(game, game.pending.payload, viewerId);
}

const one: Table = { red: ['red_1#1'] };

describe('counter prompts tell the truth', () => {
  it.each([
    ['sly_deal#1', 'Sly Deal', "You won't take a property."],
    ['forced_deal#1', 'Forced Deal', 'Nothing gets swapped.'],
    ['deal_breaker#1', 'Deal Breaker', "You won't take a set."],
    ['debt_collector#1', 'Debt Collector', "You won't collect $5."],
  ])('tells the attacker that %s was blocked', (cardId, name, result) => {
    const state = sayNo(play(table({ utility: ['utility_1#1'] }, { red: ['red_1#1'], brown: ['brown_1#1', 'brown_1#2'] }, [[cardId], ['just_say_no#1']]), cardId), 'p2');
    expect(copy(state, 'p1')).toEqual({ heading: `House Bot blocked your ${name}`, detail: `${result} Let it stand.` });
  });

  it('follows a chain to any depth', () => {
    let state = play(table({}, one, [['sly_deal#1', 'just_say_no#2'], ['just_say_no#1', 'just_say_no#3']]), 'sly_deal#1');
    state = sayNo(state, 'p2');
    expect(copy(state, 'p1')).toEqual({ heading: 'House Bot blocked your Sly Deal', detail: "You won't take a property. Answer with Just Say No, or let it stand." });
    state = sayNo(state, 'p1');
    expect(copy(state, 'p2')).toEqual({ heading: 'Ann countered your Just Say No', detail: 'Takes your Red property.' });
    state = sayNo(state, 'p2');
    expect(copy(state, 'p1').heading).toBe('House Bot blocked your Sly Deal');
  });

  it('names a Sly Deal loss only when one pick is possible', () => {
    const single = play(table({}, one, [['sly_deal#1'], []]), 'sly_deal#1');
    expect(copy(single, 'p2')).toEqual({ heading: 'Ann played Sly Deal', detail: 'Takes your Red property.' });
    const many = play(table({}, { red: ['red_1#1', 'red_1#2'], pink: ['pink_1#1'], utility: ['utility_1#1'] }, [['sly_deal#1'], []]), 'sly_deal#1');
    expect(copy(many, 'p2').detail).toBe('Takes one of your properties: Pink, Red ×2 or Utility.');
  });

  it('names both sides of a Forced Deal', () => {
    const single = play(table({ utility: ['utility_1#1'] }, { pink: ['pink_1#1'] }, [['forced_deal#1'], []]), 'forced_deal#1');
    expect(copy(single, 'p2').detail).toBe('Swaps your Pink for their Utility.');
    const many = play(table({ utility: ['utility_1#1'] }, { pink: ['pink_1#1'], red: ['red_1#1'] }, [['forced_deal#1'], []]), 'forced_deal#1');
    expect(copy(many, 'p2').detail).toBe('Swaps one of yours (Pink or Red) for their Utility.');
  });

  it('names a Deal Breaker set only when one is complete', () => {
    const single = play(table({}, { brown: ['brown_1#1', 'brown_1#2'] }, [['deal_breaker#1'], []]), 'deal_breaker#1');
    expect(copy(single, 'p2').detail).toBe('Takes your complete Brown set.');
    const many = play(table({}, { brown: ['brown_1#1', 'brown_1#2'], utility: ['utility_1#1', 'utility_1#2'] }, [['deal_breaker#1'], []]), 'deal_breaker#1');
    expect(copy(many, 'p2').detail).toBe('Takes one complete set: Brown or Utility.');
  });

  it('keeps the amount for a payment', () => {
    const state = play(table({}, { red: ['red_1#1'], brown: ['brown_1#1', 'brown_1#2'] }, [['debt_collector#1'], []]), 'debt_collector#1');
    expect(copy(state, 'p2').detail).toBe('Debt Collector: pay $5 unless you stop it.');
  });

  it('says what a No Mercy card takes', () => {
    const game = table({}, one, [['unfair_trade#a'], []], 'no_mercy');
    game.players[0].bank = ['money_1#1'];
    game.players[1].bank = ['money_4#1'];
    expect(copy(play(game, 'unfair_trade#a'), 'p2').detail).toBe('Swaps your $4 Bank for their $1 Bank.');
  });

  it('names who was not collected from when several players owe', () => {
    let state = createGame({ seed: 13, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'House Bot' }, { id: 'p3', name: 'Riley' }] });
    state.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
    state.currentPlayerIndex = 0;
    state.players[0].hand = ['its_my_birthday#1'];
    state.players[1].hand = [];
    state.players[1].bank = ['money_2#1'];
    state.players[2].hand = ['just_say_no#1'];
    state.players[2].bank = ['money_2#2'];
    state = applyAction(state, { type: 'play_action', playerId: 'p1', cardId: 'its_my_birthday#1' }).state;
    expect(copy(sayNo({ ...state, players: state.players.map((player) => (player.id === 'p2' ? { ...player, hand: ['just_say_no#2'] } : player)) }, 'p2'), 'p1').detail)
      .toBe("You won't collect $2 from House Bot. Let it stand.");
    state = applyAction(state, { type: 'counter_response', playerId: 'p2', useJustSayNo: false }).state;
    state = applyAction(state, { type: 'pay_request', playerId: 'p2', cards: ['money_2#1'] }).state;
    expect(copy(sayNo(state, 'p3'), 'p1').detail).toBe("You won't collect $2 from Riley. Let it stand.");
  });

  it.each([
    [{}, 'Nothing is taken: you have no properties.'],
    [{ red: ['red_1#1'] }, 'Nothing is taken: you keep your only property.'],
  ])('says a Repossession takes nothing from %o', (lanes, detail) => {
    const state = play(table({}, lanes as Table, [['repossession#1'], []], 'no_mercy'), 'repossession#1');
    expect(copy(state, 'p2').detail).toBe(detail);
  });

  function shacked(target: Table, cardId: string, color?: PropertyColor): GameState {
    const game = table(one, target, [[cardId], []], 'no_mercy');
    game.players[1].properties.red.push({ cardId: 'shack#1', assignedColor: 'red', attachedToCardId: 'red_1#1' });
    const result = applyAction(game, { type: 'play_action', playerId: 'p1', cardId, color });
    expect(result.error).toBeUndefined();
    return result.state;
  }

  it('includes an attached Shack in what Market Crash takes', () => {
    expect(copy(shacked(one, 'market_crash#1'), 'p2').detail).toBe('Takes your Red property and its Shack.');
    expect(copy(shacked({ red: ['red_1#1', 'red_1#2'], pink: ['pink_1#1'] }, 'market_crash#1'), 'p2').detail)
      .toBe('Takes one of your properties: Pink or Red ×2 (1 with a Shack).');
  });

  it('includes an attached Shack in what Super Sly Deal takes', () => {
    expect(copy(shacked(one, 'super_sly_deal#1', 'red'), 'p2').detail).toBe('Takes your Red property and its Shack.');
    expect(copy(shacked({ red: ['red_1#1', 'red_1#2'] }, 'super_sly_deal#1', 'red'), 'p2').detail)
      .toBe('Takes all of these: Red ×2 (1 with a Shack).');
  });

  it('never claims a bigger payment than the payer can make', () => {
    const short = play(table({}, { brown: ['brown_1#1'] }, [['debt_collector#1'], ['just_say_no#1']]), 'debt_collector#1');
    expect(copy(short, 'p2').detail).toBe('Debt Collector: pay $1, all you have of the $5, unless you stop it.');
    expect(copy(sayNo(short, 'p2'), 'p1').detail).toBe("You won't collect $1. Let it stand.");
    const broke = play(table({}, {}, [['debt_collector#1'], ['just_say_no#1']]), 'debt_collector#1');
    expect(copy(broke, 'p2').detail).toBe('Debt Collector: you have nothing to pay the $5 with.');
    expect(copy(sayNo(broke, 'p2'), 'p1').detail).toBe('House Bot had nothing to pay with. Let it stand.');
  });

  it('tells a payer holding only $0 cards that they still go over', () => {
    const one0 = play(table({}, { brown: ['wild_all#1'] }, [['debt_collector#1'], ['just_say_no#1']]), 'debt_collector#1');
    expect(copy(one0, 'p2').detail).toBe('Debt Collector: your $0 card still goes toward the $5, unless you stop it.');
    expect(copy(sayNo(one0, 'p2'), 'p1').detail).toBe("You won't get House Bot's $0 card. Let it stand.");
    const two0 = play(table({}, { brown: ['wild_all#1'], red: ['wild_all#2'] }, [['debt_collector#1'], ['just_say_no#1']]), 'debt_collector#1');
    expect(copy(two0, 'p2').detail).toBe('Debt Collector: your $0 cards still go toward the $5, unless you stop it.');
    expect(copy(sayNo(two0, 'p2'), 'p1').detail).toBe("You won't get House Bot's $0 cards. Let it stand.");
  });

  it('counts No Mercy debt for what a payer cannot cover', () => {
    const short = play(table({}, { brown: ['brown_1#1'] }, [['yoink#1'], ['just_say_no#1']], 'no_mercy'), 'yoink#1');
    expect(copy(short, 'p2').detail).toBe('Yoink!: pay $1, all you have, and owe $9 as a debt, unless you stop it.');
    expect(copy(sayNo(short, 'p2'), 'p1').detail).toBe("You won't collect $1 now or a $9 debt. Let it stand.");
    const broke = play(table({}, {}, [['yoink#1'], ['just_say_no#1']], 'no_mercy'), 'yoink#1');
    expect(copy(broke, 'p2').detail).toBe('Yoink!: owe $10 as a debt, unless you stop it.');
    expect(copy(sayNo(broke, 'p2'), 'p1').detail).toBe("You won't collect a $10 debt. Let it stand.");
    const chipless = play(table({}, { brown: ['brown_1#1'] }, [['yoink#1'], []], 'no_mercy'), 'yoink#1');
    chipless.players[1].debtChipsRemaining = 0;
    expect(copy(chipless, 'p2').detail).toBe('Yoink!: pay $1, all you have of the $10, unless you stop it.');
  });

  it('says what a bot took once it has picked', () => {
    let state = play(table({}, one, [['sly_deal#1'], []]), 'sly_deal#1');
    state = applyAction(state, { type: 'counter_response', playerId: 'p2', useJustSayNo: false }).state;
    state = applyAction(state, getLegalActions(state, 'p1')[0].action).state;
    expect(lossLine(state, state.history.at(-1)!, 'p2')).toBe('Ann took your Red property.');
    expect(lossLine(state, state.history.at(-1)!, 'p1')).toBeNull();
  });

  it('shows the truthful words on the response panel', () => {
    const state = sayNo(play(table({}, one, [['sly_deal#1'], ['just_say_no#1']]), 'sly_deal#1'), 'p2');
    const { container } = render(<PromptPanel
      game={state} viewer={state.players[0]} prompt={{ kind: 'response', playerId: 'p1', text: '' }}
      legalActions={getLegalActions(state, 'p1')} contextualActions={[]} disabled={false} pendingPayment={null}
      selectedPaymentCards={[]} selectedPaymentTotal={0} totalPayableValue={0} paymentCanSubmit={false}
      selectedSelectionCardId={null} actionDetailText={() => null} onRunAction={vi.fn()} onPropertySelectionClick={vi.fn()}
      onPaymentCardToggle={vi.fn()} onAutoSelectPayment={vi.fn()} onSubmitSelectedPayment={vi.fn()} onOpenChoices={vi.fn()}
    />);
    expect(container.querySelector('.counter-summary')).toHaveTextContent("House Bot blocked your Sly DealYou won't take a property. Let it stand.");
  });
});
