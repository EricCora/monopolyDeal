import { getCardDisplayName } from '../cards/catalog';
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
  const [chosenCard, setChosenCard] = useState<string | null>(null);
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
  const variants = legal.flatMap(({ action, ...option }, index) =>
    'cardId' in action && action.cardId === chosenCard ? [{ ...option, action, id: String(index) }] : []);
  const request = game.pending?.kind === 'payment' ? game.pending.payload : null;
  const payable = schoolPayableCards(game);
  const payment = paymentSelection(payable, selected, request?.amount ?? null, game.variant ?? 'classic');

  function choose(action: Action) {
    if (why) return;
    if (lesson) {
      setChosenCard(null);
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
        instruction: why ? (succeeded ? 'Goal met' : 'Try a different move') : lesson?.instruction ?? schoolScenarios[puzzle].instruction,
        result: error && lesson ? <p role="alert">{error}</p> : why && (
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
      forceInputBlocked={Boolean(why)}
      reducedMotion={reducedMotion}
      legalActions={legal}
      contextualActions={prompt.kind === 'main' ? [] : legal}
      revealedPlayerId={schoolPlayer}
      playableCardIds={new Set(legal.flatMap(({action}) => 'cardId' in action && action.cardId ? [action.cardId] : []))}
      selectedCardId={chosenCard}
      selectedPaymentCards={payment.cards}
      selectedPaymentTotal={payment.selectedTotal}
      totalPayableValue={payment.totalPayableValue}
      paymentCanSubmit={payment.canSubmit}
      pendingPayment={request}
      paymentError={error}
      chooser={chosenCard && variants.length ? {cardId: chosenCard, cardLabel: getCardDisplayName(chosenCard, game.variant), variants} : null}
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
      onCardClick={card => {
        if (!lesson) return;
        const choices = legal.filter(({action}) => 'cardId' in action && action.cardId === card);
        if (choices.length === 1) choose(choices[0].action);
        else setChosenCard(card);
      }}
      onPropertySelectionClick={(_owner, _color, card) => {
        const pick = legal.find(({action}) => action.type === 'sly_deal_pick' && action.cardId === card);
        if (pick) choose(pick.action);
      }}
      onPaymentCardToggle={(id) => setSelected((cards) => cards.includes(id) ? cards.filter((card) => card !== id) : [...cards, id])}
      onAutoSelectPayment={() => { if (request) setSelected(autoSelectPayment(game)); }}
      onClearPayment={() => setSelected([])}
      onSubmitSelectedPayment={() => {
        if (payment.canSubmit) choose({ type: 'pay_request', playerId: schoolPlayer, cards: payable.filter((id) => payment.cards.includes(id)) });
      }}
      onUndoLastPlay={noAction}
      onResetTurnPlays={noAction}
      onCloseChooser={() => setChosenCard(null)}
      onRevealTurn={noAction}
      onNavigateHome={onLeave}
    />
  );
}
