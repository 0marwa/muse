# muse

see sound. play a song and watch it turn into sand patterns or liquid ripples, then save them as svg

## run

```
python3 -m http.server 5173
```

then open localhost:5173 in chrome

## tiles

drop a song (any tab) and press 3. it reads the whole song at once (a few seconds) and makes a tile every time the pattern changes

- pick a treatment (sand or liquid) and play with the panel, the tiles update live
- click tiles to pick them, shift click for a range, a = all
- style picked = lock the current look onto those tiles, so different tiles can have different looks
- ▶ on a tile plays the song from that moment
- export picked = a folder named after the song, in the place you choose (remembered for next time). or a zip in downloads
- fewer / more tiles: skip repeats, new tile after, and plate tension (lower = more variety)

## keys

1 = sand
2 = liquid
3 = tiles
a = pick all tiles
space = play/pause
s = save svg
f = freeze
