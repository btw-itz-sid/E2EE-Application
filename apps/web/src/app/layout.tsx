import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { Providers } from '@/components/Providers';

export const metadata: Metadata = {
  title: 'CipherChat — Private by design. Secure by default.',
  description:
    'End-to-End Encrypted real-time messaging application powered by Web Crypto API, ECDH P-256, HKDF-SHA256, and AES-256-GCM.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="font-sans antialiased min-h-screen">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
