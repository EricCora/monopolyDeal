import { Component, createRef, type ReactNode } from 'react';

interface CardFlightsProps {
  /** Changes whenever the game does. Cards are only measured across a change. */
  flightKey: number;
  enabled: boolean;
  duration?: number;
  /** Reduced motion: cards fade in where they land instead of travelling. */
  crossFade?: boolean;
  /** Each card's pile and owner (`cardPlaces`). Given these, a card only travels when its
   * place changed, however far the layout moved it. */
  places?: Record<string, string>;
  className?: string;
  children: ReactNode;
}

interface Measured {
  x: number;
  y: number;
  width: number;
  zone: string | null;
  owner: string | null;
  face: HTMLElement | null;
  /** A bank, deed or chip standing in for a card it doesn't draw. */
  marker: boolean;
}

type Snapshot = Map<string, Measured> | null;

interface Flight {
  id: string;
  element: HTMLElement;
  face: HTMLElement;
  from: Pick<Measured, 'x' | 'y' | 'width' | 'owner'>;
  to: Measured;
  distance: number;
  /** The card changed hands, as in a payment. */
  paid: boolean;
}

const FLIGHT_MS = 420;
// A big reshuffle snaps its shortest moves, so a crowded board stays smooth.
const MAX_FLIGHTS = 28;
const EASING = 'cubic-bezier(0.2, 0.85, 0.25, 1)';
const CROSS_FADE_MS = 150;
// A marker covers its whole bank, deed or chip; the card landing there stays this size.
const MARKED_CARD_WIDTH = 44;
const PAYMENT_STAGGER_MS = 80;

function measure(element: HTMLElement): Measured | null {
  const rect = element.getBoundingClientRect();
  if (rect.width === 0) return null;
  const marker = element.classList.contains('flip-mark');
  const width = element.offsetWidth || rect.width;
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
    width: marker ? Math.min(width, MARKED_CARD_WIDTH) : width,
    marker,
    zone: element.dataset.flipZone ?? null,
    owner: element.closest<HTMLElement>('[data-flip-origin]')?.dataset.flipOrigin ?? null,
    face: element.querySelector<HTMLElement>('.card-view'),
  };
}

/**
 * Glides every card to its new place after a game update, whoever made the move: the iOS
 * app's matched-geometry animation. Each card that moved is hidden while a copy flies from
 * its old spot, in a layer above everything, so scrolling boards can't clip it. Cards mark
 * themselves with `data-flip-id`; an unseen card arrives from its `data-flip-origin` owner.
 * The hand animates its own cards, so moves within it are left alone.
 */
export class CardFlights extends Component<CardFlightsProps> {
  private root = createRef<HTMLDivElement>();
  private layer = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(previous: CardFlightsProps): Snapshot {
    if (previous.flightKey === this.props.flightKey || !this.props.enabled || !this.root.current) return null;
    const rects = new Map<string, Measured>();
    this.root.current.querySelectorAll<HTMLElement>('[data-flip-id]').forEach((element) => {
      const measured = measure(element);
      if (measured) rects.set(element.dataset.flipId as string, measured);
    });
    return rects;
  }

  private inFlight = new Map<string, Animation>();

  componentDidUpdate(previous: CardFlightsProps, _state: unknown, snapshot: Snapshot) {
    if (!snapshot || !this.root.current) return;
    const flights: Flight[] = [];
    this.root.current.querySelectorAll<HTMLElement>('[data-flip-id]').forEach((element) => {
      const now = measure(element);
      if (!now) return;
      const id = element.dataset.flipId as string;
      const before = snapshot.get(id);
      if (this.props.places && previous.places?.[id] === this.props.places[id]) return;
      if (before && before.zone === 'hand' && now.zone === 'hand') return;
      let from: Pick<Measured, 'x' | 'y' | 'width' | 'owner'>;
      if (before) from = before;
      else {
        if (now.zone === 'hand') return;
        const origin = element.closest<HTMLElement>('[data-flip-origin]');
        if (!origin) return;
        const rect = origin.getBoundingClientRect();
        from = { x: rect.left + rect.width / 2, y: rect.top + 24, width: now.width * 0.4, owner: now.owner };
      }
      const distance = Math.hypot(from.x - now.x, from.y - now.y);
      if (distance < 3 && from.width === now.width) return;
      // A deed or bank only marks the spot, so the card keeps the face it left with.
      const face = now.face ?? before?.face;
      if (!face) return;
      flights.push({ id, element, face, from, to: now, distance, paid: from.owner !== now.owner });
    });
    let payments = 0;
    flights
      .sort((left, right) => right.distance - left.distance)
      .slice(0, MAX_FLIGHTS)
      .forEach((flight) => this.fly(flight, flight.paid ? PAYMENT_STAGGER_MS * payments++ : 0));
  }

  private fly({ id, element, face, from, to }: Flight, delay: number) {
    const layer = this.layer.current;
    if (!layer || typeof face.animate !== 'function') return;
    // A card that moves again replaces its copy, so there's never a second one.
    this.inFlight.get(id)?.cancel();
    const marker = to.marker || !to.face;
    const width = marker ? Math.min(from.width, to.width) : to.width;
    const copy = face.cloneNode(true) as HTMLElement;
    copy.removeAttribute('id');
    copy.setAttribute('aria-hidden', 'true');
    copy.setAttribute('tabindex', '-1');
    copy.style.setProperty('--card-w', `${width}px`);
    copy.style.position = 'absolute';
    copy.style.visibility = 'visible';
    copy.style.left = `${to.x - width / 2}px`;
    copy.style.top = `${to.y - (width * 1.4) / 2}px`;
    layer.appendChild(copy);
    // A marked deed or bank stays visible under the card landing on it.
    if (!marker) element.style.visibility = 'hidden';
    const dx = from.x - to.x, dy = from.y - to.y;
    const lift = Math.min(16, Math.hypot(dx, dy) * 0.06, Math.max(0, Math.min(from.y, to.y) - 36));
    const frames = this.props.crossFade ? [{ opacity: 0 }, { opacity: 1 }] : [
      { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / width})`, boxShadow: '0 18px 30px rgba(0,0,0,0.5)' },
      { transform: `translate(${dx / 2}px, ${dy / 2 - lift}px) scale(${(from.width / width + 1) / 2})`, boxShadow: '0 14px 24px rgba(0,0,0,0.42)' },
      { transform: 'none', boxShadow: '0 2px 4px rgba(0,0,0,0.3)' },
    ];
    const flight = copy.animate(frames, {
      duration: this.props.crossFade ? CROSS_FADE_MS : this.props.duration ?? FLIGHT_MS,
      easing: EASING,
      delay: this.props.crossFade ? 0 : delay,
      fill: 'backwards',
    });
    this.inFlight.set(id, flight);
    const finish = () => {
      if (!marker) element.style.visibility = '';
      copy.remove();
      if (this.inFlight.get(id) === flight) this.inFlight.delete(id);
    };
    flight.onfinish = finish;
    flight.oncancel = finish;
  }

  render() {
    return (
      <div ref={this.root} className={this.props.className}>
        {this.props.children}
        <div ref={this.layer} className="card-flight-layer" aria-hidden="true" />
      </div>
    );
  }
}
