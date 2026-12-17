import type { Metadata } from "next";
import { Noto_Sans_JP } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/Navbar";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteAnalytics } from "@/components/SiteAnalytics";

const notoSansJp = Noto_Sans_JP({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-sans-jp",
  display: "swap",
});

export const metadata: Metadata = {
  title: "弘前・周辺9市町村 イベントマップ",
  description:
    "弘前市および隣接8市町村（黒石市・平川市・つがる市・大鰐町・藤崎町・板柳町・鶴田町・西目屋村）の自治体・公的イベントと地域・民間イベントを、地図と時系列で一覧できるイベントマップ。",
  openGraph: {
    title: "弘前・周辺9市町村 イベントマップ",
    description:
      "弘前市と隣接8市町村のイベントを、地図とカレンダーで探せる広域イベントマップ（公的情報＋地域イベント）。",
    type: "website",
    locale: "ja_JP",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" className={notoSansJp.variable}>
      <body className="font-sans antialiased min-h-screen flex flex-col bg-[#faf9f6] text-[#162a42]">
        <Navbar />
        <main className="flex-1 flex flex-col">{children}</main>
        <SiteFooter />
        <SiteAnalytics />
      </body>
    </html>
  );
}
