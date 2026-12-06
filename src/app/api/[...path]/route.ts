import { handleApi } from '@/server/api';

/** Every /api request goes to the one dispatcher in src/server/api.ts. */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = (req: Request) => handleApi(req);
export const POST = (req: Request) => handleApi(req);
