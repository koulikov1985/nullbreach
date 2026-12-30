// Prepares the game's graphics programs side by side while the game downloads. The engine alone makes them one
// after the other and freezes the page meanwhile. The list comes with the game (shaders.json, written by
// tools/web/record.mjs) and is replaced by what this very phone really used. A program that is not on the list
// is simply made the normal way, so a wrong or missing list only costs time.
const NBWarm = (function () {
	const STORE = 'nbgraphics', KEEP = 6;            // forget programs not used for this many starts
	const LINK = 0x8B82, COMPILE = 0x8B81, DONE = 0x91B1, VERT = 0x8B31, FRAG = 0x8B30;
	let gl = null, raw = {}, ext = null, attrs = null;
	let list = [], bundle = '';                      // {v, f, tf, tfm, first, age, n: how many times it is needed}
	const ready = new Map(), swap = new WeakMap(), sh = new WeakMap(), pr = new WeakMap();
	const known = new Set(), used = new Map();
	let started = false, fresh = 0;
	const stats = { made: 0, taken: 0, missed: 0 };
	const ids = new Map();
	const sid = (s) => { let i = ids.get(s); if (i === undefined) { i = ids.size; ids.set(s, i); } return i; };
	const key = (p) => sid(p.v) + ',' + sid(p.f) + ',' + (p.tf ? p.tfm + p.tf.join() : '');

	function unpack(d) {
		const src = d.src.map((ix) => ix.map((i) => d.lines[i]).join('\n'));
		return d.prog.map(([v, f, tf, tfm, first, age, n]) => ({ v: src[v], f: src[f], tf, tfm, first: !!first, age: age || 0, n: n || 1 }));
	}

	function pack(progs) {
		const lines = [], at = new Map(), src = [], of = new Map();
		const put = (s) => {
			if (!of.has(s)) {
				of.set(s, src.length);
				src.push(s.split('\n').map((l) => { if (!at.has(l)) { at.set(l, lines.length); lines.push(l); } return at.get(l); }));
			}
			return of.get(s);
		};
		const prog = progs.map((p) => [put(p.v), put(p.f), p.tf, p.tfm, p.first ? 1 : 0, p.age, p.n]);
		return { attrs, bundle, lines, src, prog };
	}

	function make(p) {
		const part = (type, text) => { const s = raw.createShader(type); raw.shaderSource(s, text); raw.compileShader(s); return s; };
		const q = raw.createProgram(), v = part(VERT, p.v), f = part(FRAG, p.f);
		raw.attachShader(q, v);
		raw.attachShader(q, f);
		if (p.tf) {
			raw.transformFeedbackVaryings(q, p.tf, p.tfm);
		}
		raw.linkProgram(q);
		raw.deleteShader(v);
		raw.deleteShader(f);
		stats.made++;
		const k = key(p);
		ready.set(k, (ready.get(k) || []).concat(q));
		return q;
	}

	function hook() {
		for (const n of ['createShader', 'shaderSource', 'compileShader', 'getShaderParameter', 'deleteShader', 'createProgram', 'attachShader',
			'transformFeedbackVaryings', 'bindAttribLocation', 'linkProgram', 'getProgramParameter']) {
			raw[n] = gl[n].bind(gl);
		}
		gl.createShader = (t) => { const s = raw.createShader(t); if (s) { sh.set(s, { t, text: '', wait: false }); } return s; };
		gl.shaderSource = (s, text) => { const m = sh.get(s); if (m) { m.text = text; } raw.shaderSource(s, text); };
		gl.compileShader = (s) => {
			const m = sh.get(s);
			if (m && known.has(m.text)) {
				m.wait = true;                       // very likely ready already, so not made a second time
			} else {
				raw.compileShader(s);
			}
		};
		gl.getShaderParameter = (s, n) => (n === COMPILE && sh.get(s) && sh.get(s).wait ? true : raw.getShaderParameter(s, n));
		gl.createProgram = () => { const p = raw.createProgram(); if (p) { pr.set(p, { parts: [], tf: null, tfm: 0, odd: false }); } return p; };
		gl.attachShader = (p, s) => { const m = pr.get(p); if (m) { m.parts.push(s); } raw.attachShader(p, s); };
		gl.transformFeedbackVaryings = (p, tf, tfm) => { const m = pr.get(p); if (m) { m.tf = Array.from(tf); m.tfm = tfm; } raw.transformFeedbackVaryings(p, tf, tfm); };
		gl.bindAttribLocation = (p, i, n) => { const m = pr.get(p); if (m) { m.odd = true; } raw.bindAttribLocation(p, i, n); };
		gl.linkProgram = (p) => {
			const m = pr.get(p);
			const v = m && m.parts.map((s) => sh.get(s)).find((x) => x && x.t === VERT);
			const f = m && m.parts.map((s) => sh.get(s)).find((x) => x && x.t === FRAG);
			if (m && !m.odd && v && f && m.parts.length === 2 && !swap.has(p)) {
				const q = { v: v.text, f: f.text, tf: m.tf, tfm: m.tfm, first: !started, age: 0 };
				const k = key(q), have = ready.get(k);
				if (!used.has(k)) {
					q.n = 0;
					used.set(k, q);
				}
				const u = used.get(k);
				u.n = Math.min(u.n + 1, 4);
				if (!have || !have.length) {
					fresh++;
				}
				if (have && have.length) {
					swap.set(p, have.pop());
					stats.taken++;
					return;
				}
			}
			stats.missed++;
			for (const s of m ? m.parts : []) {
				const x = sh.get(s);
				if (x && x.wait) {
					x.wait = false;
					raw.compileShader(s);
				}
			}
			raw.linkProgram(p);
		};
		// Everything else that names a program is passed on to the one prepared earlier.
		for (const n of ['getProgramParameter', 'getProgramInfoLog', 'useProgram', 'getUniformLocation', 'getAttribLocation', 'getActiveUniform',
			'getActiveAttrib', 'getActiveUniforms', 'getActiveUniformBlockName', 'getActiveUniformBlockParameter', 'getUniformBlockIndex', 'getUniformIndices',
			'uniformBlockBinding', 'getTransformFeedbackVarying', 'getFragDataLocation', 'getUniform', 'validateProgram']) {
			const o = gl[n].bind(gl);
			gl[n] = (p, ...rest) => o((p && swap.get(p)) || p, ...rest);
		}
		const del = gl.deleteProgram.bind(gl);
		gl.deleteProgram = (p) => { if (p && swap.has(p)) { del(swap.get(p)); swap.delete(p); } del(p); };
	}

	async function saved() {
		try {
			const r = await (await caches.open(STORE)).match('list');
			return r ? await r.json() : null;
		} catch (err) {
			return null;
		}
	}

	// Gets the lists, opens the canvas and prepares what the menu needs. `tell(done, all)` reports real progress.
	async function begin(canvas, tell) {
		const [own, pre] = await Promise.all([saved(), fetch('shaders.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
		attrs = (pre && pre.attrs) || (own && own.attrs) || { antialias: false };
		gl = canvas.getContext('webgl2', attrs);
		if (!gl) {
			return;
		}
		for (const n of gl.getSupportedExtensions() || []) {
			if (!/lose_context|debug/.test(n)) {
				gl.getExtension(n);
			}
		}
		ext = gl.getExtension('KHR_parallel_shader_compile');
		hook();
		bundle = pre ? pre.id : '';
		list = own ? unpack(own) : [];
		if (pre && (!own || own.bundle !== pre.id)) {
			const have = new Set(list.map(key));
			list = list.concat(unpack(pre).filter((p) => !have.has(key(p))));
		}
		for (const p of list) {
			p.age++;
		}
		const now = [];
		for (const p of list.filter((x) => x.first)) {
			known.add(p.v);
			known.add(p.f);
			for (let i = 0; i < p.n; i++) {
				now.push(make(p));
			}
			if (now.length % 8 < 2) {
				await new Promise((r) => setTimeout(r, 0));
			}
		}
		const end = performance.now() + 60000;
		while (ext && now.length && performance.now() < end) {
			let n = 0;
			for (const q of now) {
				n += raw.getProgramParameter(q, DONE) ? 1 : 0;
			}
			tell(n, now.length);
			if (n === now.length) {
				break;
			}
			await new Promise((r) => setTimeout(r, 60));
		}
	}

	// The menu is up: prepare what levels need, a little at a time.
	function later() {
		started = true;
		const rest = gl ? list.filter((x) => !x.first && !used.has(key(x))) : [];
		const step = () => {
			for (const p of rest.splice(0, 2)) {
				if (!used.has(key(p))) {
					known.add(p.v);
					known.add(p.f);
					make(p);
				}
			}
			if (rest.length) {
				setTimeout(step, 30);
			}
		};
		setTimeout(step, 300);
		setTimeout(save, 8000);
	}

	function gather() {
		const all = new Map(list.filter((p) => p.age < KEEP).map((p) => [key(p), p]));
		for (const [k, p] of used) {
			all.set(k, p);
		}
		return pack([...all.values()]);
	}

	async function save() {
		if (!gl || !window.isSecureContext || !window.caches) {
			return;
		}
		if (fresh || list.some((p) => p.age >= KEEP) || bundle) {
			fresh = 0;
			try {
				await (await caches.open(STORE)).put('list', new Response(JSON.stringify(gather())));
			} catch (err) {
				console.warn('Graphics list not kept:', err);
			}
		}
	}

	document.addEventListener('visibilitychange', () => { if (document.hidden && fresh) { save(); } });
	return { begin, later, save, gather, stats, news: () => fresh };
}());
