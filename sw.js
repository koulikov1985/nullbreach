// Keeps the whole game on the phone, so it starts without the network. Browsers only run this on
// secure (https) addresses and on localhost. VERSION and FILES are filled in by build_web.py.
const VERSION = 'nullbreach-60c9a5ba6d4e';
const FILES = ["./", "index.apple-touch-icon.png", "index.audio.position.worklet.js", "index.audio.worklet.js", "index.icon.png", "index.js", "index.pck", "index.png", "index.wasm", "manifest.json", "shaders.json", "warm.js"];

self.addEventListener('install', (ev) => {
	ev.waitUntil((async () => {
		const cache = await caches.open(VERSION);
		const missing = [];
		for (const f of FILES) {                       // the page has already put the big files here on a first visit
			if (!(await cache.match(f))) {
				missing.push(new Request(f, { cache: 'no-cache' }));
			}
		}
		await cache.addAll(missing);                   // all or nothing
		await self.skipWaiting();
	})());
});

self.addEventListener('activate', (ev) => {
	ev.waitUntil((async () => {
		for (const k of await caches.keys()) {
			if (k.startsWith('nullbreach-') && k !== VERSION) {
				await caches.delete(k);
			}
		}
		await self.clients.claim();
	})());
});

self.addEventListener('fetch', (ev) => {
	const url = new URL(ev.request.url);
	if (ev.request.method !== 'GET' || url.origin !== location.origin) {
		return;
	}
	ev.respondWith((async () => {
		const cache = await caches.open(VERSION);
		const key = ev.request.mode === 'navigate' ? './' : ev.request;
		return (await cache.match(key, { ignoreSearch: true })) || fetch(ev.request);
	})());
});
