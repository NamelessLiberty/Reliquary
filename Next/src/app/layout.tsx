import type { Metadata } from "next";
import appConfig from "../../../reliquary.json";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("http://localhost:" + appConfig.next.port),
  title: {
    default: "Reliquary",
    template: "Reliquary | %s",
  },
  description: "Self hosted documentation engine",
  applicationName: "Reliquary",
  manifest: "/site.webmanifest",
  icons: {
    icon: "/favicon.ico",
    apple: "/apple-icon.png",
  },
  openGraph: {
    title: "Reliquary",
    description: "Self hosted documentation engine",
    type: "website",
    images: [{ url: "/logo.png", width: 512, height: 512, alt: "Reliquary" }],
  },
  twitter: {
    card: "summary",
    title: "Reliquary",
    description: "Self hosted documentation engine",
    images: ["/logo.png"],
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased font-sans">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
