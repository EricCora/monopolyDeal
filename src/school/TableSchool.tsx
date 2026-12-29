import { useState } from 'react';
import { getLegalActions, getNextPrompt, getSetCompletionCount, type Action } from '../engine';
import { Icon } from '../ui/components/icons';
import { autoSelectPayment, paymentSelection } from '../ui/paymentSelection';
import { GameTableScreen } from '../ui/screens/GameTableScreen';
import { openSchoolLesson, playSchoolLesson, schoolLessons } from './schoolLesson';
import { loadFinishedLessons, markLessonFinished } from './schoolProgress';
import { openSchoolPuzzle, playSchoolChoice, schoolPayableCards, schoolPlayer, schoolScenarios, type SchoolPuzzle } from './schoolPuzzle';
import './tableSchool.css';

const noAction = () => {};

export function TableSchool({ onGuided, onHome, onOpenRules, reducedMotion }: {
  onGuided?: () => void;
  onHome: () => void;
  onOpenRules: () => void;
  reducedMotion: boolean;
}) {
  const [puzzle, setPuzzle] = useState<SchoolPuzzle | null>(null);
  const [lessonId, setLessonId] = useState<string | null>(null);
  const finished = puzzle || lessonId ? [] : loadFinishedLessons();
  const lesson = schoolLessons.find((item) => item.id === lessonId);

  if (lesson) return <SchoolTable key={lesson.id} lesson={lesson} puzzle="rent" onLeave={() => setLessonId(null)} onOpenRules={onOpenRules} reducedMotion={reducedMotion} />;

  if (puzzle) return <SchoolTable puzzle={puzzle} onLeave={() => setPuzzle(null)} onOpenRules={onOpenRules} reducedMotion={reducedMotion} />;

  return (
    <section className="home-screen">
      <header className="menu-nav">
        <button type="button" className="icon-button" onClick={onHome} aria-label="Home"><Icon name="back" /></button>
        <h1>Table School</h1>
      </header>
      <div className="home-list">
        {onGuided && <button className="home-row" type="button" onClick={onGuided}>Play a guided first game</button>}
        {Object.entries(schoolScenarios).map(([id, scenario]) => (
          <button className="home-row" key={id} type="button" onClick={() => setPuzzle(id as SchoolPuzzle)}>
            {scenario.title}
            {finished.includes(id) ? <span className="school-done" role="img" aria-label="Finished">✓</span> : null}
          </button>
        ))}
        {schoolLessons.map((item) => (
          <button className="home-row" key={item.id} type="button" onClick={() => setLessonId(item.id)}>
            {item.title}
            {finished.includes(item.id) ? <span className="school-done" role="img" aria-label="Finished">✓</span> : null}
          </button>
        ))}
      </div>
    </section>
  );
}

function SchoolTable({ puzzle, lesson, onLeave, onOpenRules, reducedMotion }: {
  puzzle: SchoolPuzzle;
  lesson?: (typeof schoolLessons)[number];
  onLeave: () => void;
  onOpenRules: () => void;
  reducedMotion: boolean;
}) {
  const [initial] = useState(() => lesson ? openSchoolLesson(lesson) : openSchoolPuzzle(puzzle));
  const [game, setGame] = useState(initial);
  const [selected, setSelected] = useState<string[]>([]);
  const [why, setWhy] = useState<string>();
  const [error, setError] = useState<string>();
  const [succeeded, setSucceeded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const prompt = getNextPrompt(game);
  // School resolves the whole counter chain before the table renders the result.
  const discardTop = game.discardPile.at(-1);
  const counterActor = discardTop ? initial.players.find((player) => player.hand.includes(discardTop))?.id : undefined;
  const legal = why ? [] : getLegalActions(game, schoolPlayer);
  const request = game.pending?.kind === 'payment' ? game.pending.payload : null;
  const payable = schoolPayableCards(game);
  const payment = paymentSelection(payable, selected, request?.amount ?? null, game.variant ?? 'classic');

  function choose(action: Action) {
    if (why) return;
    if (lesson) {
      const played = playSchoolLesson(lesson, game, action);
      if (!played) return;
      if (!('game' in played) || !played.game) {
        setError(played.error);
        return;
      }
      setGame(played.game);
      setError(undefined);
      if (played.finished) {
        markLessonFinished(lesson.id);
        setSucceeded(played.succeeded);
        setWhy(played.why);
      }
      return;
    }
    const result = playSchoolChoice(puzzle, game, action);
    if (!result) return;
    if ('error' in result) {
      setError(result.error);
      return;
    }
    markLessonFinished(puzzle);
    // Both puzzles are about keeping your one complete set.
    setSucceeded(getSetCompletionCount(result.game.players[1]) > 0);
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
        title: lesson?.title ?? schoolScenarios[puzzle].tableTitle,
        counterActor,
        instruction: why ? 'Puzzle complete' : lesson?.instruction ?? schoolScenarios[puzzle].instruction,
        result: !why && lesson ? (
          // Lessons offer their plays as buttons: the table's own card chooser lives with the match.
          <section className="prompt-panel glass-panel school-result" aria-label="Lesson choices">
            {error ? <p role="alert">{error}</p> : null}
            <div>
              {legal.map((option) => (
                <button key={JSON.stringify(option.action)} type="button" className="secondary-button" onClick={() => choose(option.action)}>{option.label}</button>
              ))}
            </div>
          </section>
        ) : why && (
          <section className="prompt-panel glass-panel school-result" aria-label="Puzzle result">
            <p className="school-outcome">{succeeded ? '✓ Goal met' : '↺ Not this time'}</p>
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
      forceInputBlocked={Boolean(why || lesson)}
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
