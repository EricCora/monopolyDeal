/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const baseCss = readFileSync(resolve(process.cwd(), 'src/ui/theme/base.css'), 'utf8');
const setupCss = readFileSync(resolve(process.cwd(), 'src/ui/theme/screens/setup.css'), 'utf8');
const layoutCss = readFileSync(resolve(process.cwd(), 'src/ui/theme/components/layout.css'), 'utf8');
const cardsCss = readFileSync(resolve(process.cwd(), 'src/ui/theme/components/cards.css'), 'utf8');
const tableCss = readFileSync(resolve(process.cwd(), 'src/ui/theme/table.css'), 'utf8');

describe('mobile/touch layout contracts', () => {
  it('keeps core form controls at a touch-friendly minimum height', () => {
    expect(baseCss).toMatch(/input,\s*select\s*{[\s\S]*min-height:\s*44px;/);
    expect(baseCss).toMatch(/button\s*{[\s\S]*min-height:\s*44px;/);
  });

  it('keeps room and legal actions full-width, with compact wrapping for Ready and Start', () => {
    expect(setupCss).toMatch(
      /@media\s*\(max-width:\s*620px\)\s*{[\s\S]*\.multiplayer-room-actions button,\s*[\s\S]*\.multiplayer-lobby-legal-actions button\s*{[^}]*flex:\s*1 1 100%;/,
    );
    expect(setupCss).toMatch(/\.multiplayer-lobby-ready \.multiplayer-ready-actions button\s*{[^}]*flex:\s*1 1 7rem;/);
  });

  it('keeps chat dock within viewport on phone breakpoints', () => {
    expect(layoutCss).toMatch(
      /@media\s*\(max-width:\s*720px\)\s*{[\s\S]*\.multiplayer-chat-dock\s*{[\s\S]*left:\s*max\(0\.65rem,\s*env\(safe-area-inset-left\)\);[\s\S]*right:\s*max\(0\.65rem,\s*env\(safe-area-inset-right\)\);[\s\S]*width:\s*auto;/,
    );
  });

  it('keeps the whole table on screen, with the player\'s board and hand in reach on narrow layouts', () => {
    expect(tableCss).toMatch(/\.game-table-screen\s*{[\s\S]*position:\s*fixed;[\s\S]*inset:\s*0;[\s\S]*overflow:\s*hidden;/);
    expect(tableCss).toMatch(/grid-template-areas:\s*'status'\s*'table'\s*'actions'\s*'hand';/);
  });

  it('leaves touches on the hand to its gestures, so holding and sliding never scrolls the page', () => {
    expect(tableCss).toMatch(/\.hand-fan\s*{[\s\S]*touch-action:\s*none;/);
    const css = `${tableCss}${cardsCss}`;
    expect(css).not.toMatch(/\.hand-fan(?!\.is-scrollable)[^{]*{[^}]*overflow-x:\s*auto/);
    // The upright phone hand scrolls sideways inside itself, and never passes that on to the page.
    const scrollable = css.match(/\.hand-fan\.is-scrollable\s*{([^}]*)}/)?.[1] ?? '';
    expect(scrollable).toMatch(/overflow-x:\s*auto/);
    expect(scrollable).toMatch(/overflow-y:\s*hidden/);
    expect(scrollable).toMatch(/overscroll-behavior-x:\s*contain/);
    expect(scrollable).toMatch(/touch-action:\s*pan-x;/);
  });

  it('places the play chooser above hand cards and makes its choices scrollable', () => {
    const overlayLayer = tableCss.match(/\.play-chooser-overlay\s*\{[^}]*z-index:\s*(\d+)/)?.[1];
    const handSource = readFileSync(resolve(process.cwd(), 'src/ui/components/HandFan.tsx'), 'utf8');
    const handLayers = handSource.match(/zIndex:([^,]*),/)?.[1].match(/\b\d+\b/g) ?? [];
    expect(overlayLayer).toBeDefined();
    expect(handLayers.length).toBeGreaterThan(0);
    expect(Number(overlayLayer)).toBeGreaterThan(Math.max(...handLayers.map(Number)));
    expect(tableCss).toMatch(/\.play-options\s*\{[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/);
  });

  it('keeps the hand lane shrinkable so card overflow becomes scrollable instead of clipped', () => {
    expect(layoutCss).toMatch(/\.player-zone\s*{[\s\S]*min-width:\s*0;/);
    expect(cardsCss).toMatch(/\.hand-zone\s*{[\s\S]*min-width:\s*0;/);
    expect(cardsCss).toMatch(/\.hand-fan\s*{[\s\S]*width:\s*100%;[\s\S]*max-width:\s*100%;[\s\S]*min-width:\s*0;[\s\S]*box-sizing:\s*border-box;/);
  });
});

describe('draw-pile card backs', () => {
  it('offsets only the card wrappers so the Deal mark remains centered inside each card', () => {
    expect(tableCss).toMatch(/\.table-draw-deck\s*>\s*span\s*\{[^}]*position:\s*absolute;/);
    expect(tableCss).not.toMatch(/\.table-draw-deck\s+span\s*\{/);
    expect(cardsCss).toMatch(/\.card-back-frame\s*\{[^}]*display:\s*grid;[^}]*place-items:\s*center;/);
  });
});
