"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cancelCover, coverNavigation } from "@/lib/ui/loading-cover";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/lib/ui/alert-dialog";

const EDITOR = "/editor";

/** The smallest screen, in CSS pixels, the editor is laid out for. */
const MIN_SCREEN = { width: 1024, height: 600 };

/**
 * True when the main input is a mouse or trackpad. Phones and tablets report a
 * coarse (touch) pointer.
 */
const hasMouse = () => window.matchMedia("(pointer: fine)").matches;

/**
 * True when the screen is at least `MIN_SCREEN`. This reads the whole screen,
 * not the browser window, so a PC with a narrow window still passes. Either
 * way round, so a screen turned to portrait counts too.
 */
const hasBigScreen = () => {
  const long = Math.max(window.screen.width, window.screen.height);
  const short = Math.min(window.screen.width, window.screen.height);
  return long >= MIN_SCREEN.width && short >= MIN_SCREEN.height;
};

/**
 * The landing page's call to action. Without both a mouse and a big enough
 * screen, it first says the floor plan editor is made for a computer, and lets
 * the visitor go on anyway.
 */
export function StartPlanningLink({ className }: { className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Link
        href={EDITOR}
        onClick={(e) => {
          if (hasMouse() && hasBigScreen()) return;
          e.preventDefault();
          cancelCover();
          setOpen(true);
        }}
        className={className}
      >
        Start planning your home
        <ArrowRight
          aria-hidden="true"
          className="size-[18px] transition-transform duration-[350ms] group-hover:translate-x-1"
        />
      </Link>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Best experienced on a computer</AlertDialogTitle>
            <AlertDialogDescription>
              Our built-in floor plan editor works best on a PC or laptop with a
              mouse. You can carry on here, but some tools may be hard to use.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay here</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                coverNavigation();
                router.push(EDITOR);
              }}
            >
              Continue anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
