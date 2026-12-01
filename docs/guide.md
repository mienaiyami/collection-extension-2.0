# Guides

## Build Instructions

npm or pnpm is required to build the extension.

```bash
# install dependencies
pnpm install

# Chromium package (output in /dist)
pnpm build

# Firefox package (output in /dist)
pnpm build:firefox

# build extension zipped (output to ./build.zip)
pnpm build:zip
```

To load the extension in your browser:

- Chrome: Run `pnpm build`. Open `chrome://extensions/`, enable developer mode, load unpacked and select `/dist`.
- Firefox: Run `pnpm build:firefox`. Open `about:debugging`, click on `This Firefox`, click on `Load Temporary Add-on` and select `/dist/manifest.json`.
