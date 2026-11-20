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

/** Asks before going on to the style quiz without a partition wall. */
export function NoWallDialog({
  open,
  onAddWall,
  onContinue,
}: {
  open: boolean;
  /** Stay in the editor to draw one. Also what closing the dialog does. */
  onAddWall: () => void;
  onContinue: () => void;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onAddWall();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            You haven&rsquo;t placed a wall yet
          </AlertDialogTitle>
          <AlertDialogDescription>
            Do you want to continue to the style quiz anyway? You can come back
            and add partition walls later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Add a wall</AlertDialogCancel>
          <AlertDialogAction onClick={onContinue}>
            Continue to quiz
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
