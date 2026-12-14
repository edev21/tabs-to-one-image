// Collects the picture from every tab in a window and hands them to the page, which
// shows, arranges and saves them.

const PAGE = 'https://edev21.github.io/tabs-to-one-image/';
const TAB_TIMEOUT_MS = 10_000;

const addressOf = (tab) => tab.url || tab.pendingUrl || '';

// The toolbar button opens the page. The page then asks for the pictures (see bridge.js).
chrome.action.onClicked.addListener(async ({ windowId }) => {
  const [alreadyOpen] = await chrome.tabs.query({ windowId, url: `${PAGE}*` });
  if (alreadyOpen) {
    await chrome.tabs.update(alreadyOpen.id, { active: true });
    await chrome.tabs.reload(alreadyOpen.id);
  } else {
    await chrome.tabs.create({ windowId, url: PAGE });
  }
});

chrome.runtime.onConnect.addListener(sendPictures);

async function sendPictures(port) {
  let open = true;
  port.onDisconnect.addListener(() => { open = false; });
  const send = (message) => { if (open) port.postMessage(message); };

  const tabs = (await chrome.tabs.query({ windowId: port.sender.tab.windowId }))
    .filter((tab) => !addressOf(tab).startsWith(PAGE))
    .sort((a, b) => a.index - b.index);
  send({ type: 'start', version: chrome.runtime.getManifest().version, count: tabs.length });

  await Promise.all(tabs.map(async (tab, position) => {
    const about = { type: 'tab', position, title: tab.title || addressOf(tab) };
    const result = await readTab(tab).catch(() => ({ reason: 'failed' }));
    try {
      send({ ...about, ...result });
    } catch {
      send({ ...about, reason: 'too-big' }); // Chrome limits messages to 64 MB
    }
  }));
  send({ type: 'done' });
}

/** Returns { data, isOnlyPicture } for a tab with a picture, or { reason }. */
async function readTab(tab) {
  const url = addressOf(tab);
  const isBlank = url === 'about:blank'; // some sites open a blank tab and put the picture in it
  if (!isBlank && !/^(https?|file|data|blob):/.test(url)) return { reason: 'not-web' };
  if (url.startsWith('file:') && !(await chrome.extension.isAllowedFileSchemeAccess())) return { reason: 'file-access' };

  let found;
  let couldLook = false;
  let tooSlow = false;
  if (!tab.discarded) {
    try {
      const frames = await withTimeout(chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: isBlank },
        func: findPictureInPage,
        args: [isBlank ? 1 : 200],
        injectImmediately: true,
      }));
      found = frames.map((frame) => frame.result).find(Boolean);
      couldLook = true;
    } catch (error) { // Chrome blocks some tabs; their address may still be an image
      tooSlow = error.message === 'timeout';
    }
  }
  if (couldLook && !found) return { reason: 'no-picture' };

  const isOnlyPicture = found?.isOnlyPicture ?? true;
  if (found?.data) return { data: found.data, isOnlyPicture };
  try {
    return { data: await download(found?.src || url), isOnlyPicture };
  } catch {
    if (tab.discarded) return { reason: 'asleep' };
    if (tooSlow) return { reason: 'loading' };
    return { reason: couldLook ? 'failed' : 'blocked' };
  }
}

function withTimeout(promise) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), TAB_TIMEOUT_MS)),
  ]);
}

/** Downloads an image and returns it as text that can be sent in a message. */
async function download(url) {
  const response = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(TAB_TIMEOUT_MS) });
  const blob = await response.blob();
  if (!response.ok || !blob.type.startsWith('image/')) throw new Error('not an image');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Runs inside a tab. Returns null if the tab has no picture, otherwise its { data },
 * or its { src } when the page does not let its picture be read. On a web page, pictures
 * shown smaller than minSize are ignored.
 */
async function findPictureInPage(minSize) {
  const isImageTab = document.contentType.startsWith('image/');
  let img, src, isOnlyPicture = true;

  if (isImageTab) {
    img = document.querySelector('img');
    src = location.href;
  } else {
    // A normal web page: take the biggest picture on it, ignoring icons and logos.
    const big = [...document.images]
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ el, box }) => el.naturalWidth && box.width >= minSize && box.height >= minSize && el.checkVisibility())
      .sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height);
    if (!big.length) return null;
    img = big[0].el;
    src = img.currentSrc || img.src;
    isOnlyPicture = big.length === 1;
  }

  // Best: the original file, normally straight from the browser's cache.
  try {
    const response = await fetch(src, { cache: 'force-cache', signal: AbortSignal.timeout(8000) });
    const blob = await response.blob();
    if (response.ok && blob.type.startsWith('image/')) {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      return { data, isOnlyPicture };
    }
  } catch { /* try the next way */ }

  // Otherwise: copy the pixels Chrome has already loaded.
  try {
    if (img.complete) {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
      return { data: canvas.toDataURL('image/png'), isOnlyPicture };
    }
  } catch { /* the page does not allow it */ }

  return { src, isOnlyPicture };
}
