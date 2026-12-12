# Landing video

The landing page plays pre-recorded clips of the 3D flat instead of loading
three.js. The source of truth is still `src/features/landing/components/RoomScene.tsx`:
change the scene there, then re-record.

## 1. Record frames

Run `npm run dev` and open each URL in any browser. Wait until it says
"Ready" and the scene settles, then click **Record**. Frames are saved to
`.landing-frames/<output>/` in the project (gitignored), rendered at 2× the
size and scaled down in step 2.

| Output          | URL                                               |
| --------------- | ------------------------------------------------- |
| `overview-wide` | `/dev/record-landing?clip=overview&w=1920&h=1080` |
| `overview-tall` | `/dev/record-landing?clip=overview&w=1080&h=2160` |
| `inside-wide`   | `/dev/record-landing?clip=inside&w=1920&h=1080`   |
| `inside-tall`   | `/dev/record-landing?clip=inside&w=1080&h=2160`   |

The overview clip is 28 s (840 frames). It opens settled on "Today", changes
stage every 6 s, and after "Working from home" goes back to "Today" over the
last 4 s (`RETURN_MS` in `src/features/landing/story.ts`), so it loops
without a jump.

The inside clip is 28.4 s (852 frames): two 14.2 s passes through the layers.
Each pass shows "Brackets" with the neutral finish (2.6 s), steps the finish
panels through `FINISH_CYCLE` (8 × 0.8 s), then shows "Connectors" and
"Wall Core" (2.6 s each). In the first pass, "Brackets" is the fly-in; it
plays once.

The opened wall starts each pass whole. In the first pass it rises out of
the flat as one wall during the fly-in. Then one kind of piece springs out
per caption: the brackets 1.3 s into "Brackets", the finish panels and then
the connectors as their captions start. The core stays put. Every piece
comes back together in the last second of "Wall Core", and the camera drifts
once around the wall per pass, so each pass ends as it began. The timings
live in `src/features/landing/explode.ts` (checked by `npm test -- explode`). The second pass starts with the camera inside the wall, and the
landing page loops it, jumping back to 14.2 s (frame 426,
`INSIDE_LOOP_START_MS`) when the clip ends. The timings live in
`src/features/landing/story.ts` (`LAYER_DURATIONS_MS`, `FINISH_MS`); the
recorder and the landing page both read them, so change them there and
re-record.

## 2. Name the new files

`public/landing` is cached by browsers for up to a week (`next.config.ts`), so
a re-recorded clip must get a new filename, or returning visitors keep playing
the old one (out of step with the captions if the timings changed).

Every clip carries a version: `inside-wide-v9.mp4`. Bump `CLIP_VERSION` in
`src/features/landing/story.ts` (`v9` → `v10`), encode all four clips to the
new names below, and `git rm` the old version's eight files (four clips, four
posters).

## 3. Encode

From the project root, with `NAME` set to the output name above, and `OUT` to
the published name, `$NAME-$V` where `V` is `CLIP_VERSION` (for example
`OUT=inside-wide-v9`):

```sh
# CRF 20 with aq-mode 3 keeps the soft shadows and flat walls free of blocks
# and banding. The colour flags convert and tag as BT.709, which browsers
# assume for HD video, so the page colours come out exactly. A keyframe every
# two seconds keeps seeking to a stage quick; for inside clips add
# -force_key_frames 14.2 too, so jumping back to the loop start doesn't stall.
ffmpeg -framerate 30 -i .landing-frames/$NAME/frame_%05d.png \
  -vf "scale=iw/2:ih/2:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p" \
  -c:v libx264 -preset veryslow -tune animation -crf 20 -x264-params aq-mode=3 -g 60 \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
  -movflags +faststart -an \
  public/landing/$OUT.mp4

# Poster: FRAME=00177 (5.9 s, "Today" settled) for overview clips, FRAME=00000 for inside.
ffmpeg -i .landing-frames/$NAME/frame_$FRAME.png -vf "scale=iw/2:ih/2:flags=lanczos" -quality 80 \
  public/landing/$OUT.webp
```

The poster needs an ffmpeg with the WebP encoder. Homebrew's `ffmpeg` doesn't
have it ("Default encoder for format webp … is probably disabled"); its
`ffmpeg-full` does. It's keg-only, so put it first on your `PATH`:

```sh
brew install ffmpeg-full
export PATH="$(brew --prefix ffmpeg-full)/bin:$PATH"
```

Or, without it, scale with ffmpeg and encode with `cwebp` (`brew install webp`),
which uses the same libwebp at the same quality:

```sh
ffmpeg -i .landing-frames/$NAME/frame_$FRAME.png -vf "scale=iw/2:ih/2:flags=lanczos" /tmp/poster.png
cwebp -q 80 /tmp/poster.png -o public/landing/$OUT.webp
```
