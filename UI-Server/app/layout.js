import './globals.css';

export const metadata = {
  title: 'Aakaar.io — Your entire startup, built in minutes',
  description:
    'Stop paying for a dozen different tools. Aakaario builds your website, customer forms, and database all in one place.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      </head>
      <body>{children}</body>
    </html>
  );
}
