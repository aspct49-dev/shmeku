// Prints a signed session cookie for a made-up Kick account, for trying the
// site on your own machine before a Kick app exists. It signs with the same
// SESSION_SECRET the server reads, so it is only as powerful as that secret:
// never run it against the live site's secret.
//
//   node --env-file=.env scripts/dev-session.mjs shmeku
//
// Then, in the browser console on http://localhost:3000:
//   document.cookie = 'sk_session=<the value printed>; path=/'

import { createHmac } from 'node:crypto';

const name = process.argv[2];
const secret = (process.env.SESSION_SECRET ?? '').trim();

if (!name || !/^[A-Za-z0-9_]{2,25}$/.test(name)) {
  console.error('Usage: node --env-file=.env scripts/dev-session.mjs <kick username>');
  process.exit(1);
}
if (secret.length < 32) {
  console.error('SESSION_SECRET is missing or shorter than 32 characters.');
  process.exit(1);
}

const id = `dev-${name.toLowerCase()}`;
const session = { id: `kick-${id}`, kick: { id, username: name, avatar: null }, signedInAt: Math.floor(Date.now() / 1000) };
const data = Buffer.from(JSON.stringify(session)).toString('base64url');
const signature = createHmac('sha256', secret).update(data).digest('base64url');

console.log(encodeURIComponent(`${data}.${signature}`));
