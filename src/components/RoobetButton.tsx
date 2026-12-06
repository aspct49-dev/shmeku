import { ROOBET } from '@/lib/site';
import { ArrowIcon } from './icons';

/** The way in to Roobet: a verb, Roobet's own wordmark, an arrow out. */
export function RoobetButton({ verb = 'Visit', small = false }: { verb?: string; small?: boolean }) {
  return (
    <a
      className={small ? 'btn btn-primary btn-small' : 'btn btn-primary'}
      href={ROOBET.url}
      target="_blank"
      rel="noreferrer"
      aria-label={`${verb} Roobet`}
    >
      {verb}
      {/* eslint-disable-next-line @next/next/no-img-element -- partner wordmark, fixed size */}
      <img className="btn-roobet" src="/roobet-wordmark.png" width={88} height={12} alt="" />
      <ArrowIcon />
    </a>
  );
}
