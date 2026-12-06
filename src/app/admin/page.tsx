import type { Metadata } from 'next';

import { AdminApp } from '@/admin/AdminApp';

import '../features.css';
import '../stream.css';
import './admin.css';
import './bingo.css';
import './provider.css';
import './overlays.css';

export const metadata: Metadata = { title: 'Admin', robots: { index: false, follow: false } };

/**
 * /admin: the shop, the Berries and the stream tools. The page itself is only
 * a shell; every figure and every change goes through /api/admin/*, which the
 * server refuses for anyone who is not an admin or a mod.
 */
export default function AdminPage() {
  return <AdminApp />;
}
