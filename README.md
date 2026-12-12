# Synce

Synce times lyrics word by word or line by line and exports SRT subtitles.

## Mac app

Build with Node.js and Xcode command line tools on macOS:

```sh
npm run build:mac
open dist/Synce.app
```

The built app runs offline without Node.js or a local server. To install it in your Applications folder, run `npm run build:mac -- "$HOME/Applications"`.

## Browser version

Run `npm start` and open [Synce in your browser](http://localhost:4173).

The two versions keep separate autosaves. Use **Save project** in one version and **Open project** in the other to transfer lyrics, timings, and settings. Reconnect the original audio file after opening the project.
