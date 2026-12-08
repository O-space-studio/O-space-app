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

## 2. Encode

From the project root, with `NAME` set to the output name above:

```sh
ffmpeg -framerate 30 -i .landing-frames/$NAME/frame_%05d.png \
  -vf "scale=iw/2:ih/2:flags=lanczos,format=yuv420p" \
  -c:v libx264 -preset slow -crf 24 -movflags +faststart -an \
  public/landing/$NAME.mp4

# Poster: frame 177 (5.9 s, "Today" settled) for overview clips, frame 0 for inside.
ffmpeg -i .landing-frames/$NAME/frame_00177.png -vf "scale=iw/2:ih/2:flags=lanczos" -quality 80 \
  public/landing/$NAME.webp
```

## 3. Zoom-out clips

"Back to your home" plays the inside clip's fly-in backwards. The fly-in is the first 78 frames (2.6 s, one `LAYER_MS`). For `SHAPE` in `wide` and `tall`:

```sh
ffmpeg -framerate 30 -start_number 0 -i .landing-frames/inside-$SHAPE/frame_%05d.png \
  -vf "trim=end_frame=78,scale=iw/2:ih/2:flags=lanczos,format=yuv420p,reverse" \
  -c:v libx264 -preset slow -crf 24 -movflags +faststart -an \
  public/landing/inside-$SHAPE-out.mp4
```

Trim and scale before `reverse`: it holds every frame in memory.
