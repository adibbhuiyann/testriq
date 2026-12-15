# Testriq on the web

When the app is opened on the web (any `github.io` address), it wears the look of the website,
testriq-app.github.io: Gloock and Hanken Grotesk, chalk paper with a fine grain, the website's header
and exam switch, its scrambling headline words, and its 3D stage on the welcome screen, the dashboard
and the course pages. The Android app never loads any of this, so its look does not change.

- `../index.html` has a small loader (`<script id="tq-web-look">`) that adds the files below on `github.io` only.
  Add `?look=web` to any address to try the web look elsewhere, or `?look=app` to turn it off.
- `web.src.css` is the stylesheet. `web.css` is built from it, with every rule scoped to `:root.tq-web`:
  `python3 web/build.py web/web.src.css web/web.css`
- `web.js` adds the header, the moving words, the stage, the 3D pictures on empty screens and the links below.
- `stage.src.js` is the 3D stage, copied from the website. `stage.js` is built from it with three.js:
  `npm install --no-save three@0.187.0 esbuild` and then `node web/build-stage.js`
- `icon-96.png` is the app icon, as the website shows it.

## Links into the app

The website's buttons open the app at an exact place with `?open=`:

| Link | Opens |
| --- | --- |
| `?open=ielts`, `?open=sat`, `?open=pte` | the course |
| `?open=ielts/speaking` | a skill |
| `?open=ielts/speaking/s1` | a part of a skill |
| `?open=ielts/speaking/s1/first` | the first test of that part |
| `?open=tests` | the practice library (also `home`, `courses`, `results`, `notebook`, `settings`, `profile`) |

The link waits until the welcome screen is done (signing in or continuing as a guest), then opens.
