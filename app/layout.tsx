import type { Metadata } from "next";
import { Barlow_Condensed, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const barlowCondensed = Barlow_Condensed({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
});

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "CAR SIMULATOR — 3D Off-Road Forest Driving Simulator",
  description:
    "Interactive 3D third-person off-road driving simulator featuring the British Army UK MRZR in a golden-hour tropical rainforest powered by React Three Fiber and Rapier physics.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${barlowCondensed.variable} ${plusJakarta.variable} h-full antialiased`}
    >
      <body className="m-0 h-full overflow-hidden bg-[#0b0f0c] font-sans text-[#f3efe6]">
        {children}
      </body>
    </html>
  );
}
