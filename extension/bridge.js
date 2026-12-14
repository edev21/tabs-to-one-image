// Runs only on the Tabs to One Image page. When the page says it is ready, this asks
// background.js for the pictures in this window and passes them on to the page.

const tell = (message) => window.postMessage({ from: 'tabs-to-one-image-extension', ...message }, location.origin);

window.addEventListener('message', (event) => {
  if (event.source !== window || event.data?.from !== 'tabs-to-one-image-page' || event.data.type !== 'ready') return;
  chrome.runtime.connect().onMessage.addListener(tell);
});
