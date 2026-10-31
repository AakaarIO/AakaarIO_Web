import "../index.css";

export const metadata = {
  title: "Aakaar",
  description: "Aakaar.io landing page",
  icons: {
    icon: "/logo_bg.png",
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
