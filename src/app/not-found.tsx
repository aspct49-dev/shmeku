import type { Metadata } from 'next';
import Link from 'next/link';

import { Seascape } from '@/components/HomeHero';
import { seasonAt } from '@/lib/season';

import './home.css';

export const metadata: Metadata = { title: 'Page Not Found' };

/** The 404: the home page's sea with the number where the name goes. */
export default function NotFound() {
  return (
    <>
      <Seascape word="404" season={seasonAt()} />

      <section className="dock">
        <div className="dock-plank" aria-hidden />
        <div className="wrap dock-inner">
          <p className="dock-pitch">
            <b>This island is not on the chart.</b> There is no page at this address. The leaderboard is still running.
          </p>
          <div className="dock-actions">
            <Link className="btn btn-dark" href="/">
              Back home
            </Link>
            <Link className="btn btn-primary" href="/leaderboard">
              View leaderboard
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
