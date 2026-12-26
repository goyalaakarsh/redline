import type { Metadata } from 'next';
import {
  Inter,
  Dancing_Script,
  Great_Vibes,
  Caveat,
  Sacramento,
} from 'next/font/google';
import { ThemeProvider } from '@/components/ThemeProvider';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-inter',
  display: 'swap',
});

const dancingScript = Dancing_Script({
  subsets: ['latin'],
  weight: ['500', '600'],
  variable: '--font-sig-dancing',
  display: 'swap',
});

const greatVibes = Great_Vibes({
  subsets: ['latin'],
  weight: ['400'],
  variable: '--font-sig-vibes',
  display: 'swap',
});

const caveat = Caveat({
  subsets: ['latin'],
  weight: ['500', '600'],
  variable: '--font-sig-caveat',
  display: 'swap',
});

const sacramento = Sacramento({
  subsets: ['latin'],
  weight: ['400'],
  variable: '--font-sig-sacramento',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Folio — Browser PDF & Image Studio',
  description:
    'Private, 100% browser-based PDF & Image Studio. Edit, annotate, redact, compress, convert, stitch, compare files, strip EXIF metadata, and generate QR codes with zero uploads.',
  openGraph: {
    title: 'Folio — Browser PDF & Image Studio',
    description:
      'Private, 100% browser-based PDF & Image Studio. Edit, annotate, redact, compress, convert, stitch, compare files, strip EXIF metadata, and generate QR codes with zero uploads.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Folio — Browser PDF & Image Studio',
    description:
      'Private, 100% browser-based PDF & Image Studio. Edit, annotate, redact, compress, convert, stitch, compare files, strip EXIF metadata, and generate QR codes with zero uploads.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${dancingScript.variable} ${greatVibes.variable} ${caveat.variable} ${sacramento.variable}`}
    >
      <body suppressHydrationWarning>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
