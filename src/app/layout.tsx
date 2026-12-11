import type { Metadata } from "next";
import { Cormorant_Garamond, Figtree } from "next/font/google";
import { LoadingCover } from "@/lib/ui/loading-cover";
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
  weight: ["400", "500", "600"],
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
          // Light mode only for now, while light mode is polished. To bring
          // dark mode back (following the computer's setting), delete
          // `forcedTheme` and uncomment the two lines below. The dark
          // colours are kept in globals.css under `.dark`, and the
          // components' `dark:` classes are untouched.
          forcedTheme="light"
          // defaultTheme="system"
          // enableSystem
          disableTransitionOnChange
        >
          {children}
          <LoadingCover />
        </ThemeProvider>
      </body>
    </html>
  );
}
