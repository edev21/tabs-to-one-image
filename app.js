// ---- Settings you can change -------------------------------------------
const IMAGES_PER_ROW = 8;
const GAP = 10; // white space between images, in pixels
// -------------------------------------------------------------------------

// The oldest extension version (see extension/manifest.json) that works with this page.
const NEEDED_EXTENSION = 2;

// Chrome cannot draw a picture bigger than this; larger ones are scaled down.
const MAX_SIDE = 32000;
const MAX_PIXELS = 150_000_000;

const REASONS = {
  'not-web': 'Not a web page',
  'file-access': 'Turn on “Allow access to file URLs” in the extension’s details',
  'no-picture': 'No big picture on this page',
  'asleep': 'Tab is asleep. Click it once, then try again',
  'loading': 'Still loading. Try again in a moment',
  'blocked': 'Chrome does not allow reading this tab',
  'too-big': 'This picture is too big to collect',
};

const $ = (id) => document.getElementById(id);
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---- Getting the pictures from the extension -------------------------------

const received = [];
let expected = null; // how many tabs the extension is looking through

window.addEventListener('message', ({ source, data }) => {
  if (source !== window || data?.from !== 'tabs-to-one-image-extension') return;
  if (data.type === 'start') {
    expected = data.count;
    $('install').hidden = true;
    $('outdated').hidden = Number(data.version) >= NEEDED_EXTENSION;
  } else if (data.type === 'tab') {
    received.push(data);
    $('hint').textContent = `${received.length} of ${count(expected, 'tab')}`;
  } else if (data.type === 'done') {
    showPictures();
  }
});
window.postMessage({ from: 'tabs-to-one-image-page', type: 'ready' }, location.origin);

setTimeout(() => {
  if (expected !== null) return;
  $('heading').textContent = 'Save the images in your tabs as one picture';
  $('install').hidden = false;
}, 2000);

// ---- Putting the pictures together ------------------------------------------

async function loadImage(data) {
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = data;
  });
  if (!img.naturalWidth || !img.naturalHeight) throw new Error('image has no size');
  return img;
}

/** Works out where each image goes: left to right, new row every IMAGES_PER_ROW. */
function layOut(images) {
  const places = [];
  let width = 0;
  let y = 0;
  for (let i = 0; i < images.length; i += IMAGES_PER_ROW) {
    const row = images.slice(i, i + IMAGES_PER_ROW);
    let x = 0;
    for (const img of row) {
      places.push({ img, x, y });
      x += img.naturalWidth + GAP;
    }
    width = Math.max(width, x - GAP);
    y += Math.max(...row.map((img) => img.naturalHeight)) + GAP;
  }
  const height = y - GAP;
  const scale = Math.min(1, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_PIXELS / (width * height)));
  return { places, width, height, scale };
}

async function buildPicture(images) {
  const { places, width, height, scale } = layOut(images);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * scale));
  canvas.height = Math.max(1, Math.floor(height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(scale, scale);
  for (const { img, x, y } of places) ctx.drawImage(img, x, y, img.naturalWidth, img.naturalHeight);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The picture is too big for Chrome to make.');
  return blob;
}

function defaultFileName() {
  const now = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return `images ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.png`;
}

// ---- The page itself ---------------------------------------------------------

async function showPictures() {
  const pictures = [];
  const skipped = [];
  // Last tab first.
  for (const tab of received.sort((a, b) => b.position - a.position)) {
    const img = tab.data && await loadImage(tab.data).catch(() => null);
    if (img) pictures.push({ img, title: tab.title, selected: tab.isOnlyPicture });
    else skipped.push({ title: tab.title, reason: REASONS[tab.reason] ?? 'Could not copy its picture' });
  }
  showSkipped(skipped);

  if (!pictures.length) {
    $('heading').textContent = 'No pictures found in this window';
    $('hint').textContent = 'Open your pictures in this window, each in its own tab, then click the extension’s button again.';
    return;
  }
  $('hint').textContent = 'Click a picture to leave it out or put it back. Drag it to change the order.';
  $('save').hidden = false;
  $('thumbs').style.setProperty('--images-per-row', IMAGES_PER_ROW);

  // The order on the page is the order in the saved picture.
  const pictureOf = new Map();
  const chosen = () => [...$('thumbs').children].map((button) => pictureOf.get(button)).filter((p) => p.selected).map((p) => p.img);
  const refresh = () => {
    const images = chosen();
    $('heading').textContent = `${count(images.length, 'picture')} ready`;
    $('save').disabled = images.length === 0;
    const scale = images.length ? layOut(images).scale : 1;
    $('size').textContent = scale < 1
      ? `Together these are too big for one image, so they will be saved at ${Math.round(scale * 100)}% of their size.`
      : '';
  };

  let dragged = null;
  for (const picture of pictures) {
    const button = document.createElement('button');
    pictureOf.set(button, picture);
    button.draggable = true;
    button.title = picture.title;
    button.setAttribute('aria-pressed', picture.selected);
    button.append(picture.img);
    picture.img.alt = picture.title || 'Picture';
    picture.img.draggable = false; // drag the whole button, not the image inside it
    button.addEventListener('click', () => {
      picture.selected = !picture.selected;
      button.setAttribute('aria-pressed', picture.selected);
      $('status').textContent = '';
      refresh();
    });
    button.addEventListener('dragstart', (event) => {
      dragged = button;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', '');
      button.classList.add('dragging');
    });
    button.addEventListener('dragend', () => {
      button.classList.remove('dragging');
      dragged = null;
      $('status').textContent = '';
      refresh();
    });
    $('thumbs').append(button);
  }
  refresh();

  // While dragging anywhere on the page, put the picture in front of the first one the pointer
  // is before (an earlier row, or the left half of a picture in the same row), or else at the end.
  document.addEventListener('dragover', (event) => {
    if (!dragged) return;
    event.preventDefault();
    const next = [...$('thumbs').children].find((button) => {
      const box = button.getBoundingClientRect();
      return event.clientY < box.top || (event.clientY <= box.bottom && event.clientX < box.left + box.width / 2);
    });
    if (next === dragged) return;
    if (next) next.before(dragged);
    else $('thumbs').append(dragged);
  });

  $('save').addEventListener('click', async () => {
    const images = chosen();
    $('save').disabled = true;
    $('status').textContent = 'Choose where to save it…';
    try {
      const file = await showSaveFilePicker({
        id: 'pictures',
        suggestedName: defaultFileName(),
        types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }],
      });
      $('status').textContent = 'Saving…';
      const writer = await file.createWritable();
      await writer.write(await buildPicture(images));
      await writer.close();
      $('status').textContent = `Saved ${count(images.length, 'picture')} as ${file.name}`;
    } catch (error) {
      $('status').textContent = error.name === 'AbortError' ? 'Not saved.' : `Something went wrong: ${error.message}`;
    }
    $('save').disabled = false;
  });
}

function showSkipped(skipped) {
  if (!skipped.length) return;
  $('skipped').hidden = false;
  $('skipped').querySelector('summary').textContent = `${count(skipped.length, 'tab')} without a picture to use`;
  $('skipped').querySelector('ul').replaceChildren(...skipped.map(({ title, reason }) => {
    const li = document.createElement('li');
    for (const text of [title, reason]) {
      const span = document.createElement('span');
      span.textContent = text;
      li.append(span);
    }
    return li;
  }));
}
