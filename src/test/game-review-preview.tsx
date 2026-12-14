// Dedicated development entry. Excluded from both production HTML entries.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../App.css';
import { GameReview, ReviewBar, ReviewButton, type ReviewPhase } from '../ui/review/GameReview';
import { decisions, exampleSnapshot } from './game-review-samples';

const snapshot = exampleSnapshot();
const params = new URLSearchParams(location.search);
const theme = params.get('theme') ?? 'carbon';
const phase = params.get('phase') as ReviewPhase || 'ready';

export function Sample() {
  const [index, select] = useState(decisions[8].index);
  const [open, show] = useState(true);
  const [note, setNote] = useState('Preview only');
  function leave(action: string) {
    show(false);
    setNote(action);
  }
  return <div className={`game-shell table-style-${theme} ${params.has('large') ? 'text-scale-large' : ''} ${params.has('contrast') ? 'is-high-contrast' : ''}`}>
    <main className="menu-screen">
      <h1>Sample only</h1>
      <p>These numbers illustrate layout and do not evaluate a real game.</p>
      <ReviewButton onOpen={() => show(true)} />
      <ReviewBar busy={false} frame={snapshot.frames.get(index)} onOpen={() => show(true)} />
      <p>{note}</p>
    </main>
    {open && <GameReview phase={phase} snapshot={snapshot} busy={false} index={index} canPractice
      onSelect={select} onWatch={() => leave('Sample replay link')} onPractice={() => leave('Sample practice link')}
      onClose={() => leave('Preview closed')} onRetry={() => leave('Sample retry')} />}
  </div>;
}

createRoot(document.getElementById('root')!).render(<Sample />);
