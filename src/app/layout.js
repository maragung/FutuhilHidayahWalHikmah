import './globals.css';
import { Plus_Jakarta_Sans } from 'next/font/google';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-sans',
});

export const metadata = {
  title: 'TPQ Futuhil Hidayah Wal Hikmah',
  description: 'Sistem Manajemen TPQ Futuhil Hidayah Wal Hikmah - Santri Qiroati',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="id" className={plusJakarta.variable}>
      <head>
        <link rel="icon" href="/favicon.ico" />
      </head>
      <body className={`${plusJakarta.className} antialiased font-sans`}>
        {children}
      </body>
    </html>
  );
}
