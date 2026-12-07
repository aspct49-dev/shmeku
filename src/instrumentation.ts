/**
 * Runs once when the server process starts (Next.js calls `register`).
 *
 * The chat bot has to be listening before anyone opens a page, so the listener
 * is started here, and the features that answer chat commands are loaded so
 * their handlers are on the chat bus: !call (calls), !guess (hunts), !join
 * (battles), !bingo (bingo), !crew (provider battles) and the Berries viewers
 * earn by chatting (earn).
 *
 * On a serverless host there is no process to keep a listener in: `ensureChat`
 * does nothing there, chat arrives by Kick's webhook, and the API route loads
 * the same features itself (src/server/api.ts imports them all).
 *
 * Next also builds this file for its edge runtime, which has no node: modules.
 * Everything is imported inside the `=== 'nodejs'` branch so that build drops it.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await Promise.all([import('./server/calls'), import('./server/hunts'), import('./server/battles'), import('./server/bingo'), import('./server/provider'), import('./server/earn')]);
    const { ensureChat } = await import('./server/kick/chat');
    ensureChat();
  }
}
