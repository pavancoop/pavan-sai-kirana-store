import type { Metadata, Viewport } from "next";
import "./globals.css";
import { CartProvider } from "@/context/CartContext";
import PWAInstall from "@/components/PWAInstall";
import { storeConfig } from "@/config/store";

export const viewport: Viewport = {
  themeColor: "#FFFFFF",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(storeConfig.siteUrl),
  alternates: {
    canonical: "/",
  },
  manifest: "/manifest.webmanifest",
  title: "Pavan Sai Kirana General Store | Groceries Delivered in 30 Mins",
  description:
    "Order fresh groceries online from Pavan Sai Kirana General Store. Fast 30-minute delivery, best prices, WhatsApp support. Minimum order ₹200.",
  keywords: [
    "Pavan Sai Kirana",
    "Pavan Sai Kirana General Store",
    "pavansaikgs",
    "grocery",
    "kirana",
    "online grocery",
    "delivery",
    "groceries",
    "dal",
    "rice",
    "spices",
    "kirana store",
  ],
  robots: {
    index: true,
    follow: true,
  },
  verification: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION }
    : undefined,
  openGraph: {
    title: "Pavan Sai Kirana General Store",
    description: "Your Everyday Groceries, Delivered to Your Door",
    url: storeConfig.siteUrl,
    siteName: storeConfig.name,
    locale: "en_IN",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const structuredData: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "GroceryStore",
    name: storeConfig.name,
    url: storeConfig.siteUrl,
    description: storeConfig.description,
    currenciesAccepted: "INR",
    openingHours: "Mo-Su 07:30-22:00",
  };
  if (storeConfig.phone && !storeConfig.phone.includes("X")) {
    structuredData.telephone = storeConfig.phone;
  }
  if (storeConfig.storeAddress && storeConfig.storeAddress !== "Store address to be configured") {
    structuredData.address = storeConfig.storeAddress;
  }

  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full flex flex-col">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
        <PWAInstall />
        <CartProvider>{children}</CartProvider>
      </body>
    </html>
  );
}
