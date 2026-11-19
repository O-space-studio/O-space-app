import type { Metadata } from "next";
import { Cormorant_Garamond, Figtree } from "next/font/google";
import { ThemeProvider } from "@/lib/ui/theme-provider";
import "./globals.css";

// Free stand-ins for the Figma fonts: Figtree for GT Walsheim Pro (body),
// Cormorant Garamond for Meno Display (headings). Swap back once licensed.
const figtree = Figtree({
  variable: "--font-body",
  subsets: ["latin"],
});

const cormorant = Cormorant_Garamond({
  variable: "--font-display",
  subsets: ["latin"],
  // Only the weights headings use; each one is a separate download.
  weight: ["400", "500"],
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  title: "Spatial Studio",
  description:
    "AI-assisted home design: describe your space and get an editable floor plan.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${figtree.variable} ${cormorant.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
