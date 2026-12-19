import type { Metadata, Viewport } from "next";
import "./styles.css";
import { AppFrame } from "../components/app-frame";

export const metadata: Metadata = {
  title: { default: "Pilot POS", template: "%s · Pilot POS" },
  description: "Retail POS core for Pilot POS"
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#18383a"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body><a className="skip-link" href="#main-content">Skip to main content</a><AppFrame>{children}</AppFrame></body>
    </html>
  );
}
