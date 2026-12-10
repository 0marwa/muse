# muse

see sound. play a song and watch it turn into sand patterns, liquid ripples or ascii letters, then save them as svg

## run

```
python3 -m http.server 5173
```

then open localhost:5173 in chrome. after changing the code, cmd+shift+r so chrome doesn't keep the old files

## ascii

press 3. the sand or the liquid drawn with letters. pick the letters (or type your own), how many columns, how dense. svg keeps real text so the font can be changed in inkscape, txt is plain text. when ripples are too small for the letters it zooms into the middle of the dish

## tiles

drop a song (any tab) and press 4. it reads the whole song at once (a few seconds) and makes a tile every time the pattern changes

- pick a treatment (sand, liquid or ascii) and play with the panel, the tiles update live
- click tiles to pick them, shift click for a range, a = all
- style picked = lock the current look onto those tiles, so different tiles can have different looks
- ▶ on a tile plays the song from that moment
- export picked = a folder named after the song, in the place you choose (remembered for next time). or a zip in downloads
- changed settings on another tab? the tiles catch up when you come back. redo tiles (r) redoes everything
- ✱ help (top of the panel, or next to each section) explains every setting
- fewer / more tiles: skip repeats, new tile after, and plate tension (lower = more variety)

## video

on sand, liquid or ascii: load a song, set the look, hit make video. it builds the mp4 frame by frame with the song as sound (square, story 9:16 or wide, 1080p or 4k, 30 or 60 fps, or just a piece of the song). quicker than the song itself, keep the tab open while it works. chrome asks where to save, other browsers put it in downloads

uses [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) (mit) in `vendor/` to pack the mp4, no install needed

## settings per tab

sand, liquid and ascii each keep their own settings (sound, colors, everything), so tweak one without wrecking the others. tiles uses the settings of its treatment's tab. ↺ reset tab = back to the start for that tab, refresh = all tabs

## keys

1 = sand
2 = liquid
3 = ascii
4 = tiles
a = pick all tiles
r = redo tiles
esc = close help
space = play/pause
s = save svg
f = freeze
