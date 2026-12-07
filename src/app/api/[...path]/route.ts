import { handleApi } from '@/server/api';

/** Every /api request goes to the one dispatcher in src/server/api.ts. */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// On a serverless host the work done after the answer (chat lines the bot sends, the look at Roobet) needs the time.
export const maxDuration = 60;

export const GET = (req: Request) => handleApi(req);
export const POST = (req: Request) => handleApi(req);
