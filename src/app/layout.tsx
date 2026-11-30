import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { brandWithYear } from "@/data/site-content";
import { readCachedSiteContent } from "@/lib/content-database";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const content = await readCachedSiteContent();
  return {
    title: brandWithYear(content),
    description: content.heroDescription || "Thoughtfully designed for the everyday moments that matter.",
  };
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
