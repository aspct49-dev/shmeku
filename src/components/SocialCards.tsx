import { SITE } from '@/lib/site';
import { CHANNELS } from './channels';

/** One card per channel: the mark, the name, what is there, and the verb. */
export function SocialCards() {
  if (CHANNELS.length === 0) return null;

  return (
    <section className="section wrap" id="socials">
      <div className="center-head">
        <h2>Follow {SITE.name}</h2>
        <p>Where the streams, the announcements and the winners are.</p>
      </div>

      <ul className="social-grid" data-count={CHANNELS.length}>
        {CHANNELS.map(({ name, blurb, href, action, brand, Icon }) => (
          <li key={name}>
            <a className="social-card" href={href} target="_blank" rel="noreferrer" style={{ ['--brand' as string]: brand }}>
              <span className="social-card-mark">
                <Icon />
              </span>
              <span className="social-card-name">{name}</span>
              <span className="social-card-blurb">{blurb}</span>
              <span className="social-card-action btn btn-primary btn-small">{action}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
