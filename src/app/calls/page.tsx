import type { Metadata } from 'next';

import { Who } from '@/components/Avatar';
import { SlotThumb } from '@/components/SlotPicker';
import { CallForm, LiveRefresh } from '@/components/StreamActions';
import { PageScene } from '@/components/PageScene';
import { formatMult } from '@/lib/bracket';
import { faceOf, type Faces } from '@/lib/faces';
import { formatMoney } from '@/lib/format';
import { SITE, SOCIALS } from '@/lib/site';
import type { SlotCall } from '@/lib/types';
import { getSession } from '@/server/auth';
import { allCalls } from '@/server/calls';
import { facesFor } from '@/server/faces';

import '../features.css';
import '../stream.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Slot Calls',
  description: `Call a slot for ${SITE.name} to play live on stream: type !call and the slot's name in the Kick chat, and follow the queue here.`,
};

const money = (n: number) => formatMoney(n, { cents: true });
const multOf = (c: SlotCall) => (c.win !== null && c.bet ? c.win / c.bet : null);

/** One call per row, in the same five columns the bonus hunt uses. */
function Rows({ calls, numbered, mine, faces }: { calls: SlotCall[]; numbered: boolean; mine: (c: SlotCall) => boolean; faces: Faces }) {
  return (
    <>
      <div className="bonus-head" aria-hidden>
        <span>{numbered ? '#' : ''}</span>
        <span>Slot</span>
        <span className="bonus-r">Bet</span>
        <span className="bonus-r">Paid</span>
        <span className="bonus-r">Multi</span>
      </div>
      <ol className="bonus-rows">
        {calls.map((c) => {
          const x = multOf(c);
          const playing = c.status === 'playing';
          // The place in the queue: what is playing has left it.
          const place = numbered && c.status === 'waiting' ? calls.filter((o) => o.status === 'waiting').indexOf(c) + 1 : '';
          return (
            <li key={c.id} className="bonus-row" data-now={playing || undefined} data-waiting={c.status === 'waiting' || c.status === 'skipped' || undefined}>
              <span className="bonus-n">{place}</span>
              <span className="bonus-slot">
                <SlotThumb name={c.slot} src={c.image} />
                <span className="bonus-text">
                  <span className="bonus-game">
                    <b>{c.slot}</b>
                    {mine(c) && (
                      <span className="tagchip" data-tone="gold">
                        Yours
                      </span>
                    )}
                  </span>
                  <i>
                    Called by <Who name={c.name} src={faceOf(faces, c.name)} />
                    {c.provider && `, ${c.provider}`}
                  </i>
                </span>
              </span>
              <span className="bonus-r bonus-bet">{c.bet === null ? '' : money(c.bet)}</span>
              <span className="bonus-r bonus-pay" data-none={c.win === null || undefined}>
                {playing ? (
                  <span className="tagchip" data-tone="now">
                    Now
                  </span>
                ) : c.status === 'waiting' ? (
                  'Waiting'
                ) : c.status === 'skipped' ? (
                  'Skipped'
                ) : c.win === null ? (
                  'Played'
                ) : (
                  money(c.win)
                )}
              </span>
              <span className="bonus-r bonus-x" data-none={x === null || undefined} data-big={(x !== null && x >= 100) || undefined}>
                {formatMult(x)}
              </span>
            </li>
          );
        })}
      </ol>
    </>
  );
}

export default async function CallsPage() {
  const [session, state] = await Promise.all([getSession(), allCalls()]);
  const isMine = (c: SlotCall) => Boolean(session) && (c.userId === session?.id || c.name.toLowerCase() === session?.kick.username.toLowerCase());

  const playing = state.calls.find((c) => c.status === 'playing') ?? null;
  const waiting = state.calls.filter((c) => c.status === 'waiting');
  const played = state.calls.filter((c) => c.status === 'done' || c.status === 'skipped').sort((a, b) => (b.doneAt ?? b.at) - (a.doneAt ?? a.at));
  const queue = playing ? [playing, ...waiting] : waiting;
  const mine = waiting.find(isMine) ?? null;
  const kick = SOCIALS.kick ? SOCIALS.kick.replace('https://', '') : 'Kick';
  const shown = played.slice(0, 40);
  // Kick profile pictures for everyone whose call is listed.
  const faces = await facesFor([...queue, ...shown]);

  return (
    <div className="wrap page" data-skin="calls">
      <PageScene name="calls" />
      <LiveRefresh seconds={state.open || playing ? 8 : 30} />

      <header className="page-head">
        <div>
          <h1 className="lettering page-title">Slot Calls</h1>
          <p className="page-lede">
            Type <b>!call</b> and a slot in chat while calls are open, like <b>!call sweet bonanza</b>. Calls are played in order, live on
            stream.
          </p>
        </div>
      </header>

      <div className="event-head">
        <h2>The Queue</h2>
        <span className="tag" data-live={state.open || undefined}>
          {state.open ? 'Calls are open' : 'Calls are closed'}
        </span>
      </div>

      {state.open ? (
        <section className="stage event-block" aria-label="Call a slot">
          <CallForm mine={mine?.slot ?? null} signedIn={Boolean(session)} />
        </section>
      ) : (
        <p className="page-note">
          Calls open during the stream at{' '}
          <a href={SOCIALS.kick} target="_blank" rel="noreferrer">
            {kick}
          </a>
          .
        </p>
      )}

      {queue.length === 0 ? (
        state.open && <p className="page-note">The queue is empty. Yours could be first.</p>
      ) : (
        <div className="call-rows">
          <Rows calls={queue} numbered mine={isMine} faces={faces} />
        </div>
      )}

      {played.length > 0 && (
        <>
          <div className="list-head">
            <h3>Played</h3>
            <span>Newest first</span>
          </div>
          <Rows calls={shown} numbered={false} mine={isMine} faces={faces} />
        </>
      )}

    </div>
  );
}
