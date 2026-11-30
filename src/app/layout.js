import localFont from 'next/font/local';
import { Outfit, Space_Grotesk } from "next/font/google";
import "./globals.css";
import ClickSpark from '@/components/clickspark';
import Cursor from '@/components/cursor';
import SmoothScroll from '@/components/Lenis';

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
});

const monument = localFont({
  src: './fonts/MonumentExtended-Regular.woff2',
  variable: '--font-monument',
  display: 'swap',
});

const SITE_NAME = "Northwind Aerospace";
const TITLE = "Northwind Aerospace | Engineering the Heart of Flight";
const DESCRIPTION =
  "A scroll-driven descent from orbit through the engines of a rocket, a fighter jet and an airliner. Northwind Aerospace builds the propulsion behind every flight.";

export const metadata = {
  ...(process.env.NEXT_PUBLIC_SITE_URL ? { metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL) } : {}),
  title: { default: TITLE, template: "%s | Northwind Aerospace" },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: ["aerospace", "propulsion", "turbofan", "rocket engine", "aviation", "Northwind"],
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: TITLE,
    description: DESCRIPTION,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#07090c",
  colorScheme: "dark",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body
        className={`${outfit.variable} ${spaceGrotesk.variable} ${monument.variable}`}
      >
        <Cursor />
        
        <SmoothScroll>
          <ClickSpark />
          {children}
        </SmoothScroll>
      </body>
    </html>
  );
}