import type { Metadata } from 'next';

import { Art } from '@/components/art';
import { Who } from '@/components/Avatar';
import { CALL_ROWS, readNumber, sizeOf, type Query } from '@/components/overlay/catalog';
import { Chip, Frame, Head, SayInChat } from '@/components/overlay/frame';
import { SlotArt } from '@/components/overlay/SlotArt';
import { faceOf } from '@/lib/faces';
import { allCalls } from '@/server/calls';
import { facesFor } from '@/server/faces';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Slot Calls Overlay' };

/**
 * /overlay/calls: the call being played, and the next few in the queue.
 * ?rows=N sets how many of the queue are listed (0 to 8, 4 unless said).
 */
export default async function CallsOverlay({ searchParams }: { searchParams: Promise<Query> }) {
  const [q, state] = await Promise.all([searchParams, allCalls()]);
  const playing = state.calls.find((c) => c.status === 'playing') ?? null;
  const waiting = state.calls.filter((c) => c.status === 'waiting');
  // Calls closed and nobody left to play: off the screen.
  if (!state.open && !playing && waiting.length === 0) return null;

  const next = waiting.slice(0, readNumber(q, CALL_ROWS));
  const more = waiting.length - next.length;
  // Each caller's Kick profile picture, beside their name. The big picture stays the slot's.
  const faces = await facesFor([playing, ...next]);

  return (
    <Frame name="calls" size={sizeOf('calls', q)}>
      <Head title="Slot Calls">{state.open ? <SayInChat command="!call" then="and a slot" /> : <Chip>Calls are closed</Chip>}</Head>

      {playing ? (
        <section key={playing.id} className="ov-card ov-in">
          <SlotArt name={playing.slot} src={playing.image} />
          <div className="ov-card-text">
            <span className="ov-label">
              <i className="ov-dot" aria-hidden />
              Playing now
            </span>
            <b className="ov-title">{playing.slot}</b>
            <span className="ov-sub">
              Called by{' '}
              <b>
                <Who name={playing.name} src={faceOf(faces, playing.name)} eager />
              </b>
            </span>
          </div>
        </section>
      ) : (
        waiting.length === 0 && (
          <section key="empty" className="ov-card ov-in">
            <Art name="chest-shut" className="ov-card-pic" eager />
            <div className="ov-card-text">
              <span className="ov-label">Calls are open</span>
              <b className="ov-title">Pick the next slot</b>
              <span className="ov-sub">The queue is empty, so yours is first</span>
            </div>
          </section>
        )
      )}

      {next.length > 0 && (
        <ol className="ov-rows">
          {next.map((c, i) => (
            <li key={c.id} className="ov-row ov-in">
              <span className="ov-row-n">{i + 1}</span>
              <SlotArt name={c.slot} src={c.image} />
              <span className="ov-row-text">
                <b>{c.slot}</b>
                <i>
                  <Who name={c.name} src={faceOf(faces, c.name)} eager />
                </i>
              </span>
            </li>
          ))}
        </ol>
      )}

      {more > 0 && (
        <p className="ov-more">
          And {more} more in the queue
        </p>
      )}
    </Frame>
  );
}
