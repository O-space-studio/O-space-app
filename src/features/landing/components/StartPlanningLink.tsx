"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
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

/**
 * True when the main input is a mouse or trackpad. Phones and tablets report a
 * coarse (touch) pointer. This reads the device, not the window size, so a PC
 * with a narrow browser window still counts as a PC.
 */
const hasMouse = () => window.matchMedia("(pointer: fine)").matches;

/**
 * The landing page's call to action. On a touch device it first says the
 * floor plan editor is made for a computer, and lets the visitor go on anyway.
 */
export function StartPlanningLink({ className }: { className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Link
        href={EDITOR}
        onClick={(e) => {
          if (hasMouse()) return;
          e.preventDefault();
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
              mouse. You can carry on here, but some tools may be hard to use on
              a small touch screen.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay here</AlertDialogCancel>
            <AlertDialogAction onClick={() => router.push(EDITOR)}>
              Continue anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
