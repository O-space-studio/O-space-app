# Landing video

The landing page plays pre-recorded clips of the 3D flat instead of loading
three.js. The source of truth is still `src/features/landing/components/RoomScene.tsx`:
change the scene there, then re-record.

## 1. Record frames

Run `npm run dev` and open each URL in any browser. Wait until it says
"Ready" and the scene settles, then click **Record**. Frames are saved to
`.landing-frames/<output>/` in the project (gitignored), rendered at 2× the
size and scaled down in step 2.

| Output                | URL                                                           |
| --------------------- | ------------------------------------------------------------- |
| `overview-light-wide` | `/dev/record-landing?clip=overview&theme=light&w=1920&h=1080` |
| `overview-light-tall` | `/dev/record-landing?clip=overview&theme=light&w=1080&h=2160` |
| `overview-dark-wide`  | `/dev/record-landing?clip=overview&theme=dark&w=1920&h=1080`  |
| `overview-dark-tall`  | `/dev/record-landing?clip=overview&theme=dark&w=1080&h=2160`  |
| `inside-wide`         | `/dev/record-landing?clip=inside&theme=dark&w=1920&h=1080`    |
| `inside-tall`         | `/dev/record-landing?clip=inside&theme=dark&w=1080&h=2160`    |

The inside clip is 35.4 s (1062 frames): two 17.7 s passes through the layers.
Each pass shows "Brackets" with the neutral finish (2.6 s), steps the finish
panels through `FINISH_CYCLE` (11 × 0.9 s), then shows "Connectors" and
"Wall Core" (2.6 s each). In the first pass, "Brackets" is the fly-in; it
plays once.

The opened wall starts each pass whole. In the first pass it rises out of
the flat as one wall during the fly-in. Then one kind of piece springs out
per caption: the brackets 1.3 s into "Brackets", the finish panels and then
the connectors as their captions start. The core stays put. Every piece
comes back together in the last second of "Wall Core", and the camera drifts
once around the wall per pass, so each pass ends as it began. The timings
live in `src/features/landing/explode.ts` (checked by `npm test -- explode`). The second pass starts with the camera inside the wall, and the
landing page loops it, jumping back to 17.7 s (frame 531,
`INSIDE_LOOP_START_MS`) when the clip ends. The timings live in
`src/features/landing/story.ts` (`LAYER_DURATIONS_MS`, `FINISH_MS`); the
recorder and the landing page both read them, so change them there and
re-record.

## 2. Name the new files

`public/landing` is cached by browsers for up to a week (`next.config.ts`), so
a re-recorded clip must get a new filename, or returning visitors keep playing
the old one (out of step with the captions if the timings changed).

The inside clips carry a version: `inside-wide-v5.mp4`. Bump
`INSIDE_CLIP_VERSION` in `src/features/landing/story.ts` (`v5` → `v6`), encode
to the new names below, and `git rm` the old version's six files. The overview
clips have no version yet; if you re-record them, give them one the same way.

## 3. Encode

From the project root, with `NAME` set to the output name above, and `OUT` to
the published name: the same as `NAME` for overview clips, `$NAME-$V` for
inside clips, where `V` is `INSIDE_CLIP_VERSION` (for example
`OUT=inside-wide-v5`):

```sh
# Inside clips only: -force_key_frames puts a keyframe where the loop starts
# (17.7 s), so jumping back doesn't stall. Leave it out for overview clips.
ffmpeg -framerate 30 -i .landing-frames/$NAME/frame_%05d.png \
  -vf "scale=iw/2:ih/2:flags=lanczos,format=yuv420p" \
  -c:v libx264 -preset slow -crf 24 -force_key_frames 17.7 -movflags +faststart -an \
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

## 4. Zoom-out clips

"Back to your home" plays the inside clip's fly-in backwards. The fly-in is the first 78 frames (2.6 s, one `LAYER_MS`). It includes the brackets popping out, so played backwards they snap back in as the camera pulls away. For `SHAPE` in `wide` and `tall`, with `V` as above:

```sh
ffmpeg -framerate 30 -start_number 0 -i .landing-frames/inside-$SHAPE/frame_%05d.png \
  -vf "trim=end_frame=78,scale=iw/2:ih/2:flags=lanczos,format=yuv420p,reverse" \
  -c:v libx264 -preset slow -crf 24 -movflags +faststart -an \
  public/landing/inside-$SHAPE-$V-out.mp4
```

Trim and scale before `reverse`: it holds every frame in memory.
