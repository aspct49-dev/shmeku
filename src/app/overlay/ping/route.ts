/**
 * GET /overlay/ping: asked by an overlay before each refresh (see Ticker).
 * An answer means the server is there to refresh from; it says nothing else.
 */
export const dynamic = 'force-dynamic';

export function GET() {
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
