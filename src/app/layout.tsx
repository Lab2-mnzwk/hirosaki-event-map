import type { Metadata } from "next";
import { Noto_Sans_JP } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/Navbar";

const notoSansJp = Noto_Sans_JP({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-noto-sans-jp",
  display: "swap",
});

export const metadata: Metadata = {
  title: "弘前・周辺9市町村 イベントマップ｜弘前市＋隣接8市町村の時系列イベント情報",
  description:
    "弘前市および隣接8市町村（黒石市・平川市・つがる市・大鰐町・藤崎町・板柳町・鶴田町・西目屋村）の自治体・公的イベントと地域・民間イベントを、地図上の時系列フローで一覧できる広域イベントマップ。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" className={notoSansJp.variable}>
      <body className="font-sans antialiased min-h-screen flex flex-col bg-[#faf9f6] text-[#162a42]">
        <Navbar />
        <main className="flex-1 flex flex-col">{children}</main>
      </body>
    </html>
  );
}
