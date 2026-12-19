import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/context/AuthContext";
import { SpendWiseProvider } from "@/context/SpendWiseContext";
import { AppShell } from "@/components/AppShell";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: "SpendWise AI — Multi-Tenant SaaS License & Renewal Management",
  description:
    "Organization-wide visibility into SaaS subscriptions, license utilization, AI savings recommendations, and renewal workflows.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`h-full antialiased ${inter.variable} ${jakarta.variable}`}>
      <body className="min-h-full text-[#0F172A]">
        <AuthProvider>
          <SpendWiseProvider>
            <AppShell>{children}</AppShell>
          </SpendWiseProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
