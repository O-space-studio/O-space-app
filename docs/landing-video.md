# Landing zoom-out clips

The frames come from re-recording the landing scene into `.landing-frames/` (gitignored).

"Back to your home" plays the inside clip's fly-in backwards. The fly-in is the first 78 frames (2.6 s, one `LAYER_MS`). For `SHAPE` in `wide` and `tall`:

```sh
ffmpeg -framerate 30 -start_number 0 -i .landing-frames/inside-$SHAPE/frame_%05d.png \
  -vf "trim=end_frame=78,scale=iw/2:ih/2:flags=lanczos,format=yuv420p,reverse" \
  -c:v libx264 -preset slow -crf 24 -movflags +faststart -an \
  public/landing/inside-$SHAPE-out.mp4
```

Trim and scale before `reverse`: it holds every frame in memory.
