# Tabs to One Image

Takes the images open in the current Chrome window's tabs, puts them side by side from the last tab to the first (8 per row to start with), and saves them as one PNG.

It has two parts:

- **The page**, https://edev21.github.io/tabs-to-one-image/, shows the pictures, arranges them and saves the result. Chrome loads it from GitHub, so changes to it reach every computer by themselves.
- **The extension**, in the `extension` folder, collects the pictures from the tabs and hands them to the page. It is installed once on each computer.

Pictures stay on the computer. The page is not allowed to send them anywhere.

## Install the extension

1. [Download the ZIP](https://github.com/edev21/tabs-to-one-image/archive/refs/heads/main.zip) and unzip it somewhere permanent.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode** (top right). Leave it on.
3. Click **Load unpacked** and choose the `extension` folder inside the unzipped folder.
4. Click the puzzle icon in Chrome's toolbar and pin **Tabs to One Image**.

To include image files from your own computer, also turn on **Allow access to file URLs** in the extension's details.

## Use it

Open the pictures in tabs, click the extension's button, click any picture you want to leave out, drag pictures to change their order or move them to another row (drop one below the last row to start a new row), then click **Save as one image**.

## Change it

- **The page** (`index.html`, `style.css`, `app.js`): push to `main`. GitHub usually publishes it within a few minutes. Images per row and the gap are at the top of `app.js`.
- **The extension** (`extension` folder): raise `version` in `manifest.json` to the next whole number, and set `NEEDED_EXTENSION` in `app.js` to the same number so the page tells people to update. On each computer, download the ZIP again, replace the files in the folder, and click the reload arrow on the extension's card in `chrome://extensions`.
