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

/**
 * Asks before a look goes on the walls: it replaces the finishes already on
 * them, including any the user chose themselves.
 */
export function ReplaceFinishesDialog({
  look,
  faces,
  onCancel,
  onReplace,
}: {
  /** The look about to go on, or null while the dialog is closed. */
  look: string | null;
  /** How many wall faces have a finish now. */
  faces: number;
  onCancel: () => void;
  onReplace: () => void;
}) {
  return (
    <AlertDialog
      open={look !== null}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Replace your wall finishes?</AlertDialogTitle>
          <AlertDialogDescription>
            {look} will change the finishes on all {faces} finished wall{" "}
            {faces === 1 ? "face" : "faces"}, whether you chose them or an
            earlier look put them there. Undo brings them back.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep my finishes</AlertDialogCancel>
          <AlertDialogAction onClick={onReplace}>
            Replace finishes
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
