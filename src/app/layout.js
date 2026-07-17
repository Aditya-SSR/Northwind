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

export const metadata = {
  title: "Northwind Aerospace",
  description: "Engineering the Heart of Flight",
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