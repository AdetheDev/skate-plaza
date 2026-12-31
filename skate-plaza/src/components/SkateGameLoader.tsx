'use client';

import dynamic from 'next/dynamic';

/**
 * Next.js rejects `ssr: false` inside a Server Component, so this small client
 * boundary holds the dynamic import and page.tsx stays a Server Component.
 */
const SkateGame = dynamic(() => import('./SkateGame'), {
  ssr: false,
  loading: () => <main className="game"><p className="notice">Loading</p></main>,
});

export default function SkateGameLoader() {
  return <SkateGame />;
}
