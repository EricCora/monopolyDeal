// The same words iOS shows, so the two can't drift apart.
import guide from '../../../apps/ios/App/Assets.xcassets/ActionCardGuide.dataset/ActionCards.json';
import './actionCardRules.css';

const sections = [
  { title: 'Action Cards: Classic', entries: guide.classic },
  { title: 'Action Cards: No Mercy', entries: guide.noMercy },
];

export function ActionCardRules() {
  return (
    <>
      {sections.map(({ title, entries }) => (
        <section key={title} className="rules-drawer-section" aria-label={title}>
          <h4>{title}</h4>
          <p>{guide.note}</p>
          <dl className="rules-cards">
            {entries.map((entry) => (
              <div key={entry.name}>
                <dt><strong>{entry.name}</strong></dt>
                <dd>{entry.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </>
  );
}
