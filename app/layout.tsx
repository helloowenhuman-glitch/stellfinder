import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://stellfinder.vercel.app"),
  title: "StellFinder",
  description: "스텔라이브 굿즈·공연·콜라보 일정을 한눈에 보는 비공식 팬 캘린더",
  openGraph: {
    title: "StellFinder",
    siteName: "StellFinder",
    description: "스텔라이브 굿즈·공연·콜라보 일정을 한눈에 보는 비공식 팬 캘린더",
  },
  twitter: {
    title: "StellFinder",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ko"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
