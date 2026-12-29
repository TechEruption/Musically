# Air Strings

Pull glowing strings out of the air with your hands, then flick them to play. Inspired by a reel by @yurii17k.

## Run

Double-click `start.bat`, or run `npm start`. It opens http://localhost:5177 in your browser. Click **Start camera** and allow the camera.

It needs Node.js and a webcam. There is nothing to install, and it works offline.

## Play

| Do this | What happens |
| --- | --- |
| Pinch thumb and index finger on both hands | A string appears between them |
| Move your hands apart or together | Lower or higher note |
| Let go | The string stays in the air |
| Flick a fingertip through it | It plays; faster is louder and brighter |
| Let go with one hand only | Bend the note with one hand, play with the other |
| Pinch the end of a string | Pick that end up again |
| Squeeze a string very short and let go | It is removed |

Keys: `Z` undo, `C` clear, `H` hide the panel. With a mouse, drag to pull a string and sweep across it to play.

## How it works

| File in `public/js` | Job |
| --- | --- |
| `tracker-worker.js` | MediaPipe Hand Landmarker, 21 points per hand, in a background thread |
| `tracker.js` | Feeds it camera frames and smooths the points |
| `instrument.js` | Pinches, strings and flicks (no camera or audio code) |
| `notes.js` | String length to one of 24 notes: C D E♭ G A♭ |
| `synth.js` | Karplus-Strong string synthesis, no samples |
| `scene.js` | Canvas 2D drawing |
| `main.js` | Connects everything |

Run the tests with `npm test`.

## Tips

- Use good light, and keep both whole hands in the picture.
- If tracking is slow, plug the laptop in and close other heavy tabs.
- Too eager or too stubborn? Change `PINCH_ON` and `MIN_FLICK` at the top of `instrument.js`.

## Privacy

Camera frames are processed in the browser. The server's security policy only lets the page connect to itself, which also blocks the usage logging built into the MediaPipe library.

## Deploy to Netlify

Run `npx netlify-cli deploy --prod --dir public`, or drag the `public` folder onto https://app.netlify.com/drop. Only `public` is needed; `server.js` is for running locally.

## Licence

MIT, see `LICENSE`. The files in `public/vendor` are Google's MediaPipe, under Apache 2.0; see the `LICENSE` and `NOTICE` there.
