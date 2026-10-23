import { z } from "zod";

// The upload: one PNG or JPEG in, a FloorplanDraft (@/lib/schema) out
export const UploadInput = z.object({
  file: z
    .file()
    .mime(["image/png", "image/jpeg"])
    .max(20 * 1024 * 1024),
});
