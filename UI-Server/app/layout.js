import './globals.css';
import FeedbackTrigger from '@/components/common/FeedbackTrigger';

export const metadata = {
  title: 'Aakaar.io – AI-Powered Design Platform',
  description: 'Create stunning websites and applications using AI. Describe your vision, and Aakaar.io will build it for you.',
  keywords: 'AI design, website builder, code generator, UI design, Next.js',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Sora:wght@300;400;500;600;700&family=Inter:wght@300;400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        {children}
        <FeedbackTrigger />
      </body>
    </html>
  );
}
