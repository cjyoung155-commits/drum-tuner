# Drum tuner

A phone tuner for a 6-piece kit (14" snare, 8/10/12/14" toms, 22" kick). It listens through the phone mic, reads the pitch of each tap, and walks each head in a star pattern so you can log every lug and see which ones to tighten or loosen.

Open it on your phone and use Share → Add to Home Screen to keep it as an app.

## How it works

- **Styles:** Rock, All-around, Funk / pop and Jazz. Each sets a note for every drum and how the top and bottom heads relate. Targets follow the tune-bot drum tuning guide.
- **Lug pitch:** tap about an inch in from the rim in front of a lug, with the other head muted. The target lug pitch is the drum note times a multiplier for that head.
- **Drum note:** hit the center with both heads ringing.
- Readings are saved on the phone (browser storage).

## Files

- `detector.js` finds each tap and measures its pitch (FFT, background-noise subtraction, lowest-strong-peak pick).
- `tunings.js` holds the kit, styles, targets, tuning instructions and star patterns.
- `app.js` is the interface. `worklet.js` streams mic audio. `sw.js` lets it open offline.
- `npm test` runs the detector against synthetic drum taps.

Font: Archivo (SIL Open Font License, `fonts/OFL.txt`).
