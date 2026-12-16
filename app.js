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

/** Works out where each image goes, given the rows as lists of images, each row from the left. */
function layOut(rows) {
  const places = [];
  let width = 0;
  let y = 0;
  for (const row of rows) {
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

async function buildPicture(rows) {
  const { places, width, height, scale } = layOut(rows);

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
  $('hint').textContent = 'Click a picture to leave it out or put it back. Drag it to change the order or move it to another row.';
  $('save').hidden = false;

  // The rows and order on the page are the rows and order in the saved picture.
  const pictureOf = new Map();
  const rowsOnPage = () => [...$('thumbs').querySelectorAll('.row')];
  const newRow = () => Object.assign(document.createElement('div'), { className: 'row' });
  const chosen = () => rowsOnPage()
    .map((row) => [...row.children].map((button) => pictureOf.get(button)).filter((p) => p.selected).map((p) => p.img))
    .filter((row) => row.length);
  const refresh = () => {
    const rows = chosen();
    const total = rows.flat().length;
    // Every row gets the same number of columns, so all previews are the same size.
    const longest = Math.max(...rowsOnPage().map((row) => row.childElementCount));
    $('thumbs').style.setProperty('--images-per-row', Math.max(IMAGES_PER_ROW, longest));
    $('heading').textContent = `${count(total, 'picture')} ready`;
    $('save').disabled = total === 0;
    const scale = total ? layOut(rows).scale : 1;
    $('size').textContent = scale < 1
      ? `Together these are too big for one image, so they will be saved at ${Math.round(scale * 100)}% of their size.`
      : '';
  };

  let dragged = null;
  let row;
  for (const [i, picture] of pictures.entries()) {
    if (i % IMAGES_PER_ROW === 0) $('thumbs').append(row = newRow());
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
      // An empty row at the bottom to drop into. Added a moment later, as changing the page
      // while a drag starts can cancel it.
      setTimeout(() => { if (dragged) $('thumbs').append(Object.assign(newRow(), { className: 'row new' })); });
    });
    button.addEventListener('dragend', () => {
      button.classList.remove('dragging');
      dragged = null;
      for (const row of rowsOnPage()) {
        row.classList.remove('new');
        if (!row.childElementCount) row.remove();
      }
      $('status').textContent = '';
      refresh();
    });
    row.append(button);
  }
  refresh();

  // While dragging anywhere on the page: the row is the last one that starts above the pointer
  // (the gap under a row belongs to it). In that row, the picture goes in front of the first one
  // whose middle is right of the pointer, or else at the row's end. Rows left empty stay as
  // empty spaces until the drag ends, so the rows below don't jump.
  document.addEventListener('dragover', (event) => {
    if (!dragged) return;
    event.preventDefault();
    const rows = rowsOnPage();
    const row = rows.findLast((r) => r.getBoundingClientRect().top <= event.clientY) ?? rows[0];
    const next = [...row.children].find((button) => {
      const box = button.getBoundingClientRect();
      return event.clientX < box.left + box.width / 2;
    });
    if (next === dragged || (!next && row.lastElementChild === dragged)) return;
    if (next) next.before(dragged);
    else row.append(dragged);
  });

  $('save').addEventListener('click', async () => {
    const rows = chosen();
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
      await writer.write(await buildPicture(rows));
      await writer.close();
      $('status').textContent = `Saved ${count(rows.flat().length, 'picture')} as ${file.name}`;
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
