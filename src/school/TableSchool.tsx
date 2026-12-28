import { useState } from 'react';
import { getLegalActions, getNextPrompt, type Action } from '../engine';
import { autoSelectPayment, paymentSelection } from '../ui/paymentSelection';
import { GameTableScreen } from '../ui/screens/GameTableScreen';
import { loadFinishedLessons, markLessonFinished } from './schoolProgress';
import { openSchoolPuzzle, playSchoolChoice, schoolPayableCards, schoolPlayer, schoolScenarios, type SchoolPuzzle } from './schoolPuzzle';
import './tableSchool.css';

const noAction = () => {};

export function TableSchool({ onHome, onOpenRules, reducedMotion }: {
  onHome: () => void;
  onOpenRules: () => void;
  reducedMotion: boolean;
}) {
  const [puzzle, setPuzzle] = useState<SchoolPuzzle | null>(null);
  const finished = puzzle ? [] : loadFinishedLessons();

  if (puzzle) return <SchoolTable puzzle={puzzle} onLeave={() => setPuzzle(null)} onOpenRules={onOpenRules} reducedMotion={reducedMotion} />;

  return (
    <section className="home-screen">
      <h1>Table School</h1>
      <div className="home-list">
        {Object.entries(schoolScenarios).map(([id, scenario]) => (
          <button className="home-row" key={id} type="button" onClick={() => setPuzzle(id as SchoolPuzzle)}>
            {scenario.title}
            {finished.includes(id) ? <span className="school-done" role="img" aria-label="Finished">✓</span> : null}
          </button>
        ))}
      </div>
      <button type="button" className="secondary-button" onClick={onHome}>Home</button>
    </section>
  );
}

function SchoolTable({ puzzle, onLeave, onOpenRules, reducedMotion }: {
  puzzle: SchoolPuzzle;
  onLeave: () => void;
  onOpenRules: () => void;
  reducedMotion: boolean;
}) {
  const [initial] = useState(() => openSchoolPuzzle(puzzle));
  const [game, setGame] = useState(initial);
  const [selected, setSelected] = useState<string[]>([]);
  const [why, setWhy] = useState<string>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const prompt = getNextPrompt(game);
  // School resolves the whole counter chain before the table renders the result.
  const discardTop = game.discardPile.at(-1);
  const counterActor = discardTop ? initial.players.find((player) => player.hand.includes(discardTop))?.id : undefined;
  const legal = why ? [] : getLegalActions(game, schoolPlayer);
  const request = game.pending?.kind === 'payment' ? game.pending.payload : null;
  const payable = schoolPayableCards(game);
  const payment = paymentSelection(payable, selected, request?.amount ?? null, 'classic');

  function choose(action: Action) {
    if (why) return;
    const result = playSchoolChoice(puzzle, game, action);
    if (!result) return;
    if ('error' in result) {
      setError(result.error);
      return;
    }
    markLessonFinished(puzzle);
    setGame(result.game);
    setWhy(result.why);
    setError(undefined);
  }

  function retry() {
    setGame(initial);
    setSelected([]);
    setWhy(undefined);
    setError(undefined);
    setAttempt((value) => value + 1);
  }

  return (
    <GameTableScreen
      key={attempt}
      school={{
        title: schoolScenarios[puzzle].tableTitle,
        counterActor,
        instruction: why ? 'Puzzle complete' : schoolScenarios[puzzle].instruction,
        result: why && (
          <section className="prompt-panel glass-panel school-result" aria-label="Puzzle result">
            <p role="status">{why}</p>
            <div>
              <button type="button" className="primary-button" onClick={retry}>Retry</button>
              <button type="button" className="secondary-button" onClick={onLeave}>Back to Table School</button>
            </div>
          </section>
        ),
      }}
      game={game}
      prompt={prompt}
      isPaused={false}
      forceInputBlocked={Boolean(why)}
      reducedMotion={reducedMotion}
      legalActions={legal}
      contextualActions={legal}
      revealedPlayerId={schoolPlayer}
      playableCardIds={new Set()}
      selectedCardId={null}
      selectedPaymentCards={payment.cards}
      selectedPaymentTotal={payment.selectedTotal}
      totalPayableValue={payment.totalPayableValue}
      paymentCanSubmit={payment.canSubmit}
      pendingPayment={request}
      paymentError={error}
      chooser={null}
      shouldShowShield={false}
      turnStatusText={prompt.text}
      isMandatoryPrompt
      mainPhaseExhausted={false}
      discardOverLimitCount={0}
      showRulesHints={false}
      coachHint={null}
      turnSnapshotsCount={0}
      showDebugActions={false}
      actionDetailText={() => null}
      onPauseToggle={noAction}
      onOpenRules={onOpenRules}
      onToggleDebugActions={noAction}
      onRunAction={choose}
      onCardClick={noAction}
      onPropertySelectionClick={noAction}
      onPaymentCardToggle={(id) => setSelected((cards) => cards.includes(id) ? cards.filter((card) => card !== id) : [...cards, id])}
      onAutoSelectPayment={() => { if (request) setSelected(autoSelectPayment(game)); }}
      onClearPayment={() => setSelected([])}
      onSubmitSelectedPayment={() => {
        if (payment.canSubmit) choose({ type: 'pay_request', playerId: schoolPlayer, cards: payable.filter((id) => payment.cards.includes(id)) });
      }}
      onUndoLastPlay={noAction}
      onResetTurnPlays={noAction}
      onCloseChooser={noAction}
      onRevealTurn={noAction}
      onNavigateHome={onLeave}
    />
  );
}
