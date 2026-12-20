import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    template: "%s — SiNila Dashboard",
    default: "SiNila — Smart Biofloc Pond Dashboard",
  },
  description:
    "Real-time IoT monitoring and automation dashboard for biofloc fish pond. Track water quality, feeding, and fish behavior.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
      suppressHydrationWarning
    >
      <body className="min-h-full">{children}</body>
    </html>
  );
}
