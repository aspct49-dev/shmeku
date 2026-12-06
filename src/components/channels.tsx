import type { ComponentType } from 'react';

import { SITE, SOCIALS } from '@/lib/site';
import { DiscordIcon, KickIcon, XIcon, YouTubeIcon } from './icons';

export interface Channel {
  name: string;
  /** What the card says under the name. */
  blurb: string;
  href: string;
  /** What the button does: "Follow" is wrong for Discord and YouTube. */
  action: string;
  /** The platform's own colour, used on the mark and on hover. */
  brand: string;
  Icon: ComponentType<{ className?: string }>;
}

const ALL: Channel[] = [
  { name: 'Kick', blurb: 'Live streams', href: SOCIALS.kick, action: 'Watch live', brand: '#53fc18', Icon: KickIcon },
  { name: 'YouTube', blurb: 'Highlights and big wins', href: SOCIALS.youtube, action: 'Subscribe', brand: '#ff4245', Icon: YouTubeIcon },
  { name: 'X', blurb: 'Announcements', href: SOCIALS.x, action: 'Follow', brand: '#f4f4f4', Icon: XIcon },
  { name: 'Discord', blurb: 'Winners and the community', href: SOCIALS.discord, action: 'Join', brand: '#7983f5', Icon: DiscordIcon },
];

/** The channels that exist: one with no link in SOCIALS is left out everywhere. */
export const CHANNELS = ALL.filter((c) => c.href);

/** Where winners are announced: the Discord if there is one, else the first channel listed. */
export const ANNOUNCED_ON = (CHANNELS.find((c) => c.name === 'Discord') ?? CHANNELS[0])?.name ?? `${SITE.name}'s stream`;
