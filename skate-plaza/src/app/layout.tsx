import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@fontsource/marcellus/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/b612-mono/latin-400.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Unfinished Line',
  description: 'A skateboarding story set in Lagos and New York, playable in your browser.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#0f1418' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
