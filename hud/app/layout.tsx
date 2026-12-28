import type { Metadata } from 'next';
import { Orbitron, Rajdhani, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const orbitron = Orbitron({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800', '900'],
  variable: '--font-orbitron',
  display: 'swap',
});

const rajdhani = Rajdhani({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-rajdhani',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Racing Royale Auto HUD',
  description:
    'High-precision Gran Turismo 7 inspired racing telemetry HUD overlay designed for Racing Royale Auto and WebGL/Three.js racing engines.',
  openGraph: {
    title: 'Racing Royale Auto HUD',
    description:
      'High-precision Gran Turismo 7 inspired racing telemetry HUD overlay designed for Racing Royale Auto and WebGL/Three.js racing engines.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Racing Royale Auto HUD',
    description:
      'High-precision Gran Turismo 7 inspired racing telemetry HUD overlay designed for Racing Royale Auto and WebGL/Three.js racing engines.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${orbitron.variable} ${rajdhani.variable} ${jetbrainsMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="bg-transparent text-white antialiased overflow-hidden select-none"
      >
        {children}
      </body>
    </html>
  );
}
