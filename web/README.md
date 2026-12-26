# Testriq's look

Off-white paper, dark olive and lime, very heavy headings, and the real objects of an exam desk
(headphones, a question booklet, a pencil, a stopwatch) cropped by the edge of the page. Light and dark.

- `../index.html` links the files below and sets `class="tq-web"` on `<html>`.
  `android/app/build.gradle` and `desktop/scripts/copy-app.js` copy them into the apps.
- `web.src.css` is the stylesheet. `web.css` is built from it, with every rule scoped to `:root.tq-web`:
  `python3 web/build.py web/web.src.css web/web.css`
- `web.js` adds the header, the page changes, the change between day and night, and the links below.
- `img/` holds the objects, rendered in Blender. Files ending in `-s` are the small versions for lists.
- `fonts/`: Anek Latin for the interface, Source Serif 4 for passages and questions (licence in `OFL.txt`).
- `icon-96.png` is the app's mark in the header.
- `stage.js`, `stage.src.js` and `build-stage.js` belong to an older look and are not loaded any more.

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
