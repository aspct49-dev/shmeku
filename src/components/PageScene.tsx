import '@/app/scenes.css';

/**
 * The place a game page is set in: a painted backdrop across the top of the
 * page, fading into a floor tinted to match. One per game, each with its own
 * light: the treasure cove, the arena, the lantern harbour, the two fleets at
 * sunset and the crow's nest at dawn. The art is in /public/art/scene-*.webp,
 * drawn as one set with the rest of the site's pictures.
 *
 * Put it first inside the page's `.wrap.page` and give that element the same
 * name as `data-skin`: the skin recolours the page's own panels to suit.
 */
export type SceneName = 'hunt' | 'battle' | 'bingo' | 'provider' | 'calls';

export function PageScene({ name }: { name: SceneName }) {
  return (
    <>
      <div className="scene-tint" data-scene={name} aria-hidden />
      <div className="scene" data-scene={name} aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element -- already sized and compressed for the page */}
        <img src={`/art/scene-${name}.webp`} alt="" width={1920} height={1080} decoding="async" draggable={false} />
      </div>
    </>
  );
}
