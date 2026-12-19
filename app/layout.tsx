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
  metadataBase: new URL("https://stellfinder.com"),
  alternates: {
    canonical: "/",
  },
  verification: {
    other: {
      "naver-site-verification": "0cf30ed1df18782eeccfd0f398ebdef048affd6e",
    },
  },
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
      <body className="min-h-full flex flex-col">
        {children}
        <footer className="bg-slate-50 px-4 pb-8 pt-3 text-center text-xs leading-relaxed text-slate-500">
          <div className="mx-auto max-w-3xl space-y-2">
            <p>
              <a
                className="inline-flex items-center gap-1.5 font-medium text-slate-600 underline underline-offset-2"
                href="mailto:stellfinder@gmail.com"
              >
                <svg
                  aria-hidden="true"
                  className="size-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="1.75"
                  viewBox="0 0 24 24"
                >
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="m3 7 9 6 9-6" />
                </svg>
                stellfinder@gmail.com
              </a>
            </p>
            <p>문의 · 오류 제보 · 삭제 요청은 위 메일로 보내 주세요.</p>
            <p>
              StellFinder는 스텔라이브 팬이 개인적으로 운영하는 비공식 일정 캘린더이며, 주식회사 스텔라이브 및 소속 멤버와 관련이 없습니다.
            </p>
            <p>
              수익을 목적으로 하지 않으며, 일정 정보는 공식 공지를 바탕으로 정리하지만 오류가 있을 수 있습니다. 정확한 내용은 각 일정의{" "}
              <a
                className="font-medium text-slate-600 underline underline-offset-2"
                href="https://stellive.me/news"
                target="_blank"
                rel="noopener noreferrer"
              >
                공식 공지
              </a>
              를 확인해 주세요.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
