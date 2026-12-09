import type { Metadata } from 'next';
import Link from 'next/link';

import { Art } from '@/components/art';
import { ROOBET, SITE, SOCIALS } from '@/lib/site';

import '../features.css';
import './privacy.css';

export const metadata: Metadata = {
  title: 'Privacy',
  description: `What ${SITE.name}'s site keeps about its visitors, in plain words: one login cookie, the entries you make, and no ads or analytics.`,
  alternates: { canonical: '/privacy' },
};

/*
 * Every statement on this page describes something the code does, and should
 * be changed with it:
 *
 *   the cookies and their lifetimes     src/server/auth.ts, src/server/http.ts
 *   what a login keeps                  src/server/auth.ts, Player in src/lib/types.ts
 *   chat commands and what is held      src/server/chatbus.ts, src/server/earn.ts
 *   Berries, the log and shop orders    src/server/berries.ts, src/server/shop.ts
 *   the leaderboard                     src/lib/standings.ts
 *   no ads, analytics or browser storage: nothing of the kind is imported
 *   anywhere under src/, and package.json has no such dependency
 */

export default function PrivacyPage() {
  const streamer = SITE.name;
  const kick = SOCIALS.kick ? (
    <a href={SOCIALS.kick} target="_blank" rel="noreferrer">
      Kick
    </a>
  ) : (
    'Kick'
  );
  const discord = SOCIALS.discord ? (
    <a href={SOCIALS.discord} target="_blank" rel="noreferrer">
      Discord
    </a>
  ) : (
    'Discord'
  );

  return (
    <div className="wrap page page--narrow pv">
      <header className="page-head">
        <div>
          <h1 className="lettering page-title">Privacy</h1>
          <p className="page-lede">
            What this site keeps about you, in plain words. It was written by reading the site&apos;s own code, not by a lawyer, and it is
            not legal advice.
          </p>
        </div>
      </header>

      <section className="pv-short" aria-labelledby="pv-short-title">
        <Art name="chest-shut" className="pv-short-chest" />
        <h2 id="pv-short-title">The Short Version</h2>
        <ul>
          <li>
            <b>No ads and no analytics.</b> Nothing here follows you from page to page.
          </li>
          <li>
            <b>One cookie</b> keeps you logged in. It lasts 30 days.
          </li>
          <li>
            <b>Chat is read for commands.</b> Anything else you say in chat is not saved.
          </li>
        </ul>
      </section>

      <article className="pv-sheet">
        <section aria-labelledby="pv-look">
          <h2 id="pv-look">If You Only Look Around</h2>
          <p>
            Nothing is saved about you. No cookie is set until you log in, and nothing is put in your browser&apos;s storage. There are no
            advertising or tracking scripts on any page.
          </p>
          <p>
            Some pictures are loaded straight from other companies: slot pictures from {ROOBET.name}&apos;s image servers, profile pictures
            from Kick&apos;s, and a shop item&apos;s picture from wherever {streamer} keeps it. Those servers see your browser ask for the
            picture, as with any image on the web. The site asks your browser not to tell them which page you were on.
          </p>
        </section>

        <section aria-labelledby="pv-login">
          <h2 id="pv-login">If You Log In with Kick</h2>
          <p>
            Logging in happens on Kick. The site never sees your Kick password and asks Kick for one permission: to read your profile. It
            does not keep the key Kick hands over; it is used once, to ask who you are.
          </p>
          <p>From that the site keeps:</p>
          <ul>
            <li>your Kick user id and username</li>
            <li>the address of your Kick profile picture</li>
            <li>when you first logged in and when you were last here</li>
          </ul>
          <p>
            If you add your {ROOBET.name} name on <Link href="/account">your account page</Link>, that is kept too, so prizes can be sent to
            you. Only {streamer} and the mods see it. You can change it or remove it there at any time.
          </p>
        </section>

        <section aria-labelledby="pv-cookie">
          <h2 id="pv-cookie">The Cookies</h2>
          <dl>
            <div>
              <dt>sk_session</dt>
              <dd>
                Set when you log in. It holds your Kick user id, username, picture address and the time you logged in, signed so it cannot
                be altered. Scripts on the page cannot read it. It lasts 30 days, and each visit starts the 30 days again. Logging out
                deletes it.
              </dd>
            </div>
            <div>
              <dt>sk_oauth</dt>
              <dd>Set for up to 10 minutes while Kick is logging you in, and deleted when Kick sends you back.</dd>
            </div>
          </dl>
          <p>Those are the only two a visitor gets. A third exists only for the admin, while connecting the chat bot.</p>
        </section>

        <section aria-labelledby="pv-chat">
          <h2 id="pv-chat">If You Take Part from Chat</h2>
          <p>
            The chat commands (<code>!join</code>, <code>!guess</code>, <code>!call</code>, <code>!bingo</code>, <code>!berries</code>) work
            without logging in here. When you use one, the site saves what the command needs: your Kick user id and username, the slot or
            the guess, and the time. Entries are shown on this site and on stream, beside your Kick name.
          </p>
          <p>
            Wherever the site shows a Kick name (an entry, a slot call, a guess, the top earners, the records) it shows that account&apos;s
            public Kick profile picture beside it. The site keeps only the picture&apos;s address: Kick sends it with a chat command, or
            the site asks Kick for it by name. If you change or remove the picture on Kick, the site follows within a few days.
          </p>
          <p>
            Every message in {streamer}&apos;s Kick chat reaches the site so it can look for a command. A message that is not a command is
            not saved. For about ten minutes the server holds a marker for each message in memory, not on disk, so the same message is never
            counted twice.
          </p>
          <p>
            While Berries are earned in chat, the server also keeps, for each Kick name that has chatted that day, how many Berries chat has
            paid them, when they last typed, and their time in chat towards the next hour. Those counters are started again every day. A
            subscription or a gifted sub is noted by the Kick name it came from, so it can be paid.
          </p>
        </section>

        <section aria-labelledby="pv-berries">
          <h2 id="pv-berries">Berries and the Shop</h2>
          <p>
            Berries are kept against a Kick username: a balance and a total earned. That record exists for anyone who has been given
            Berries, logged in or not. The last 2,000 changes are kept in a log: who, how many, why, and which mod made the change if one
            did. The top earners are shown publicly, by Kick name.
          </p>
          <p>
            If you put your {ROOBET.name} name on your account, the server looks up what that {ROOBET.name} account has wagered under the code
            this month, to pay the Berries wagering earns. It keeps, against the {ROOBET.name} account&apos;s id, how much of the month&apos;s
            wager has been paid for. Take the name off your account and it stops being looked up.
          </p>
          <p>
            A shop order keeps your Kick name, your {ROOBET.name} name at the time, the item, what it cost, any note you wrote, and what was
            decided and by whom. You, {streamer} and the mods see your orders; other visitors do not.
          </p>
          <p>
            A prize claim sent from <Link href="/claim">the claim page</Link> keeps your Kick name and what you typed: what you won, your{' '}
            {ROOBET.name} username and your Discord username, with what was decided and by whom. You and {streamer}&apos;s admins see your
            claims; mods and other visitors do not.
          </p>
        </section>

        <section aria-labelledby="pv-board">
          <h2 id="pv-board">The Leaderboard</h2>
          <p>
            The leaderboard comes from {ROOBET.name}, not from this site. {ROOBET.name} tells the site the usernames and wagered totals of
            players who signed up with code {ROOBET.code}. The site hides most of each name before showing it and does not save the list.
          </p>
        </section>

        <section aria-labelledby="pv-where">
          <h2 id="pv-where">Where It Is Kept, and for How Long</h2>
          <p>
            In files on the server that runs this site. The site&apos;s code sends your details to no one. The only outside services it talks
            to are Kick (to log you in, read chat and post the bot&apos;s replies) and {ROOBET.name} (for the leaderboard and the list of
            slots).
          </p>
          <p>
            Nothing is cleared on a timer. Records stay until {streamer} removes them, apart from the logs, which drop their oldest lines as
            new ones arrive.
          </p>
          <p>
            The company that hosts the server may keep its own technical logs, such as the address your request came from. That happens
            outside this site&apos;s code, so this note cannot speak for it.
          </p>
        </section>

        <section aria-labelledby="pv-change">
          <h2 id="pv-change">Changing or Removing Something</h2>
          <p>
            Change or remove your {ROOBET.name} name on <Link href="/account">your account page</Link>. Log out there to delete the cookie.
          </p>
          <p>
            For anything else, such as having an entry or your whole record taken off, ask {streamer} on {kick} or {discord}. There is no
            form or email address for this, and no automatic way to do it yet.
          </p>
        </section>

        <section aria-labelledby="pv-age">
          <h2 id="pv-age">Who This Site Is For</h2>
          <p>
            Adults. The streams are about gambling, and the site is meant for people aged 18 or older. If this note and the site ever
            disagree, the site is what is actually happening: tell {streamer} so the note can be put right.
          </p>
        </section>
      </article>
    </div>
  );
}
