"use client";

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

/** Asks before a new plan replaces the current one, erasing the whole project. */
export function ReplaceDialog({
  open,
  onCancel,
  onReplace,
}: {
  open: boolean;
  onCancel: () => void;
  onReplace: () => void;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Start a new plan?</AlertDialogTitle>
          <AlertDialogDescription>
            This erases everything in your current project: your plan, the walls
            you&rsquo;ve added, your quiz answers and your design. It
            can&rsquo;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep my plan</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onReplace}>
            Erase and start new
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
