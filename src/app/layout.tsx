import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Leap — Practice Portal", template: "%s · Leap" },
  description: "Client accounting, CRM and HMRC filing portal for Leap and clients.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body className="font-sans">{children}</body>
    </html>
  );
}
