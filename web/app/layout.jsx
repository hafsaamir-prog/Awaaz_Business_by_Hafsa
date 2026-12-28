import './globals.css';
import Providers from '../components/Providers';

export const metadata = { title: 'آواز بزنس · Awaaz Business', description: 'Run your business by voice' };
export const viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }) {
  return (
    <html lang="ur" dir="rtl">
      <body className="min-h-screen"><Providers>{children}</Providers></body>
    </html>
  );
}
