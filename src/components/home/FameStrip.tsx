import Link from 'next/link';

import { formatMult } from '@/lib/bracket';
import { faceOf, type Faces } from '@/lib/faces';
import { formatCount, formatMoney } from '@/lib/format';
import type { Hall } from '@/lib/records';
import { Who } from '../Avatar';

/**
 * Three of the records, on brass plates nailed to a plank, and the way in to
 * the rest. Which three depends on what has been set so far; with nothing on
 * record the plank is not put up at all.
 */
export function FameStrip({ hall, faces }: { hall: Hall; faces: Faces }) {
  // `who` marks a plate whose value is a viewer's name: it gets their Kick picture.
  const plates: { label: string; value: string; detail: string; who?: boolean }[] = [];

  const hit = hall.hits[0];
  if (hit) plates.push({ label: 'Biggest Multiplier', value: formatMult(hit.mult), detail: [hit.slot, hit.player].filter(Boolean).join(', ') || hit.where });

  const hunt = hall.hunts[0];
  if (hunt) plates.push({ label: 'Biggest Hunt', value: formatMoney(hunt.final, { cents: !Number.isInteger(hunt.final) }), detail: `#${hunt.number} ${hunt.name}` });

  const fighter = hall.fighters[0];
  if (fighter) {
    plates.push(
      fighter.titles > 0
        ? { label: 'Most Battle Titles', value: fighter.name, who: true, detail: `${formatCount(fighter.titles)} ${fighter.titles === 1 ? 'title' : 'titles'}, ${formatCount(fighter.wins)} matches won` }
        : { label: 'Most Matches Won', value: fighter.name, who: true, detail: `${formatCount(fighter.wins)} of ${formatCount(fighter.played)} played` },
    );
  }

  const guesser = hall.guessers[0];
  if (guesser && guesser.wins > 0)
    plates.push({ label: 'Sharpest Guesser', value: guesser.name, who: true, detail: `Closest on ${formatCount(guesser.wins)} ${guesser.wins === 1 ? 'hunt' : 'hunts'}` });

  const slot = hall.slots[0];
  if (slot) plates.push({ label: "Chat's Favourite Slot", value: slot.slot, detail: `Picked ${formatCount(slot.picks)} ${slot.picks === 1 ? 'time' : 'times'}` });

  const shown = plates.slice(0, 3);
  if (shown.length === 0) return null;

  return (
    <section className="wrap hm-fame" aria-labelledby="hm-fame-title">
      <div className="hm-plank">
        <h2 className="hm-plank-title" id="hm-fame-title">
          In the Hall of Fame
        </h2>
        <dl className="hm-plates">
          {shown.map((p) => (
            <div className="hm-plate" key={p.label}>
              <dt>{p.label}</dt>
              <dd className="hm-plate-value">{p.who ? <Who name={p.value} src={faceOf(faces, p.value)} /> : p.value}</dd>
              <dd className="hm-plate-detail">{p.detail}</dd>
            </div>
          ))}
        </dl>
        <Link className="btn btn-small btn-dark" href="/hall-of-fame">
          Every record
        </Link>
      </div>
    </section>
  );
}
