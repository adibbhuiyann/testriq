# Testriq for Windows

The same app as the web and Android versions, in its own window, with an installer built by GitHub.

## Download

https://github.com/adibbhuiyann/testriq/releases/download/windows/Testriq-Setup.exe

The website's Windows button points here. The installer is not code-signed, so Windows SmartScreen
may say it "protected your PC" the first time: choose **More info**, then **Run anyway**.
(A code-signing certificate removes that warning; see "Signing" below.)

## How it is built

Every push to `main` that changes the app (`index.html`, `bank.js`, `config.js`, `web/`) or this
folder runs `.github/workflows/windows.yml` on a Windows machine. It:

1. copies the app's files into `desktop/app` (`scripts/copy-app.js`, the same files the Android
   app carries, plus `app-extra/`: the speech bridge and the fonts),
2. builds `Testriq-Setup.exe` with electron-builder, version `1.1.<build number>`,
3. starts the new app once with `--smoke-test` (it must open and load the app, or nothing is
   published),
4. replaces the files on the `windows` release, so the download address above never changes.

Installed apps check that release for updates and install them when Testriq closes.

## What the Windows app adds

- **Offline files.** The app is served from `testriq://app/` inside the installer, with its fonts,
  so practice works without the internet.
- **Speech-to-text.** Windows has no recogniser the app can use, so `app-extra/desktop.js` listens
  to the microphone, notices pauses and sends each piece of speech (at most about 25 seconds) to the
  Worker's `transcribe` action. It gives the app the same `window.TestriqSpeech` bridge as Android,
  and keeps IELTS answers as WAV files for voice marking.
- **Locked down.** Electron's fuses are set in `package.json` (`electronFuses`): the app's files are
  sealed in `app.asar` and Windows checks the seal at every start, so a changed copy won't run;
  the app can't be started as plain Node.js or with a debugger, and has no developer tools.
- **Window niceties.** The window remembers its size and place; the title bar follows the app's
  light or dark look; links open in the normal browser; F11 is full screen.

The Worker must be version 1.0.5 or later (it allows the `testriq://app` origin and has the
`transcribe` action). With an older Worker the app still works and speaking answers are typed.

## Run it on your computer

```
cd desktop
npm install
npm start
```

`npm run dist` builds the installer on Windows (it lands in `desktop/dist`).

## Signing (optional)

To remove the SmartScreen warning, buy a code-signing certificate, add it to the repository's
secrets as `CSC_LINK` (the .pfx, base64) and `CSC_KEY_PASSWORD`, and in the workflow's
"Build the installer" step replace `CSC_IDENTITY_AUTO_DISCOVERY: "false"` with
`CSC_LINK: ${{ secrets.CSC_LINK }}` and `CSC_KEY_PASSWORD: ${{ secrets.CSC_KEY_PASSWORD }}`.
