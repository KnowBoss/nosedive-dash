// The dash page: one HTML document, its style and its one inline script under the response's nonce, loading the
// editor bundle and the reader's two packages from `<base>vendor/` (never a CDN). On the trunk it is a WYSIWYG Markdown
// editor for dashes; off it, the current dash read-only (marked, then DOMPurify, as brij's reader renders Markdown).
// It fetches the trunk when it loads and when the pilot presses Refresh, and never on a timer.
// The client is kept as String.raw, written without backticks or "${", so its text is exactly what the browser runs.

export type PageOpts = { base: string; nonce: string; pageKey: string; mounted: boolean };

/** Escapes text for HTML. */
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** JSON for a `<script type="application/json">` block: nothing in it can close the block. */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");

export const STYLE = String.raw`
:root { color-scheme: light dark; --bg: #fbfbfa; --fg: #1f2328; --muted: #656d76; --line: #d8dee4; --card: #ffffff; --accent: #0969da; --warn: #9a6700; --warnbg: #fff8c5; --bad: #cf222e; --badbg: #ffebe9; --ok: #1a7f37; }
@media (prefers-color-scheme: dark) { :root { --bg: #0d1117; --fg: #e6edf3; --muted: #8d96a0; --line: #30363d; --card: #161b22; --accent: #4493f8; --warn: #d29922; --warnbg: #2e2a1a; --bad: #f85149; --badbg: #2d1617; --ok: #3fb950; } }
* { box-sizing: border-box; }
body { margin: 0; font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--bg); color: var(--fg); }
header.top { display: flex; align-items: center; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--line); background: var(--card); flex-wrap: wrap; }
header.top h1 { font-size: 16px; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 40ch; }
header.top .dates { color: var(--muted); }
header.top .spacer { flex: 1; }
.read { color: var(--muted); font-size: 12px; }
button { font: inherit; padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--fg); cursor: pointer; }
button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
button:disabled { opacity: .5; cursor: default; }
input, select { font: inherit; padding: 3px 6px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--fg); }
.banner { margin: 12px 16px 0; padding: 10px 12px; border-radius: 6px; border: 1px solid var(--warn); background: var(--warnbg); }
.banner.bad { border-color: var(--bad); background: var(--badbg); }
.banner code { font-size: 12px; }
main { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 16px; padding: 16px; }
main.single { grid-template-columns: minmax(0, 1fr); max-width: 980px; margin: 0 auto; }
aside h2, section h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); margin: 16px 0 6px; }
aside ul { list-style: none; margin: 0; padding: 0; }
aside li a { display: block; padding: 4px 8px; border-radius: 6px; color: var(--fg); text-decoration: none; }
aside li a.on { background: var(--line); }
aside li small { display: block; color: var(--muted); }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 12px 16px; }
.row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 6px 0; }
.row label { color: var(--muted); }
.toolbar { display: flex; gap: 4px; flex-wrap: wrap; border-bottom: 1px solid var(--line); padding-bottom: 6px; margin-bottom: 6px; }
.toolbar button { padding: 2px 8px; }
.editor { min-height: 320px; }
.editor .ProseMirror { outline: none; min-height: 300px; padding: 4px 2px; white-space: pre-wrap; word-wrap: break-word; }
.editor .ProseMirror p { margin: .5em 0; }
.md table, .editor table { border-collapse: collapse; } .md td, .md th, .editor td, .editor th { border: 1px solid var(--line); padding: 3px 8px; }
.md pre, .editor pre { background: var(--bg); padding: 8px; border-radius: 6px; overflow: auto; }
.md blockquote, .editor blockquote { margin: 0; padding-left: 12px; border-left: 3px solid var(--line); color: var(--muted); }
table.list { width: 100%; border-collapse: collapse; } table.list td { padding: 3px 4px; vertical-align: middle; }
table.list input[type=text] { width: 100%; }
.tier { display: inline-block; min-width: 4.5em; font-size: 12px; color: var(--muted); }
.links li { margin: 3px 0; }
.status { min-height: 1.5em; color: var(--muted); }
.status.bad { color: var(--bad); } .status.ok { color: var(--ok); }
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.muted { color: var(--muted); }
.hidden { display: none !important; }
@media (max-width: 760px) { main { grid-template-columns: 1fr; } .split { grid-template-columns: 1fr; } }
`;

export const CLIENT = String.raw`
(function () {
	var boot = JSON.parse(document.getElementById("dash-boot").textContent);
	var base = boot.base, key = boot.key;
	var state = { view: null, editor: null, dirty: false, open: null, links: [], efforts: [], conflict: null, busy: false };
	var $ = function (id) { return document.getElementById(id); };
	var el = function (tag, attrs, kids) {
		var e = document.createElement(tag);
		for (var k in attrs || {}) { if (attrs[k] == null) continue; if (k === "text") e.textContent = attrs[k]; else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]); else e.setAttribute(k, attrs[k]); }
		(kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
		return e;
	};
	function call(method, path, body) {
		var opts = { method: method, credentials: "same-origin", headers: { accept: "application/json" } };
		if (method !== "GET") { opts.headers["content-type"] = "application/json"; opts.headers["x-page-key"] = key; opts.body = JSON.stringify(body || {}); }
		return fetch(base + path.replace(/^\//, ""), opts).then(function (r) { return r.json().then(function (j) { j.httpStatus = r.status; return j; }); });
	}
	function say(text, tone) { var s = $("status"); s.textContent = text || ""; s.className = "status" + (tone ? " " + tone : ""); }
	function when(iso) {
		if (!iso) return "never";
		var d = new Date(iso);
		return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
	}
	function render(md) {
		var html = window.marked ? window.marked.parse(md || "", { gfm: true }) : "";
		var clean = window.DOMPurify ? window.DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ["style", "form", "input", "button", "select", "textarea", "option", "iframe", "object", "embed", "svg", "math"], FORBID_ATTR: ["style", "srcset"] }) : "";
		var box = el("div", { class: "md" });
		box.innerHTML = clean;
		box.querySelectorAll("a[href]").forEach(function (a) {
			var h = a.getAttribute("href") || "";
			if (/^https:\/\//i.test(h)) { a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener noreferrer"); }
			else if (h.charAt(0) !== "#") { a.removeAttribute("href"); a.setAttribute("title", h); }
		});
		return box;
	}
	var TIERS = [["tier-1", "Tier 1: will ship"], ["tier-2", "Tier 2: should"], ["tier-3", "Tier 3: stretch"], ["ongoing", "Ongoing"]];
	var store = function (d) { return "dash.unsaved:" + d.id + ":" + d.hash; };

	function header(v) {
		var h = $("top"); h.textContent = "";
		var d = v.doc;
		var title = d ? d.title : v.current ? v.current.title : "No dash";
		h.appendChild(el("span", { class: "read", text: "Dash" }));
		h.appendChild(el("h1", { text: title, title: title }));
		if (d) h.appendChild(el("span", { class: "dates", text: d.start + " to " + d.end + (d.daysLeft != null ? ", " + d.daysLeft + (d.daysLeft === 1 ? " day" : " days") + " left" : d.status === "planned" ? " (planned)" : d.status === "past" ? " (ended)" : "") }));
		h.appendChild(el("span", { class: "spacer" }));
		var tz = "Today " + v.today + " (" + v.timezone.zone + (v.timezone.fallback ? ": " + v.timezone.why + ", so UTC" : "") + ")";
		h.appendChild(el("span", { class: "read", text: tz }));
		var read = v.from ? "Read " + v.from.ref + " at " + String(v.from.commit || "").slice(0, 7) + ", fetched " + when(v.from.fetchedAt) : "No trunk to read";
		if (v.fetch && !v.fetch.ok) read += " (the last fetch failed: " + v.fetch.error + ")";
		h.appendChild(el("span", { class: "read", id: "read", text: read }));
		h.appendChild(el("button", { id: "refresh", text: "Refresh", title: "Fetch the trunk and read it again", onclick: function () { load(state.open, true); } }));
	}

	function offTrunk(v) {
		var m = $("main"); m.className = "single"; m.textContent = "";
		var c = v.checkout;
		var b = el("div", { class: "banner", id: "branch-note" });
		var on = c.branch ? "on the branch " + c.branch : "on a detached HEAD";
		b.appendChild(el("strong", { text: "Read-only: the hero's main checkout is " + on + ", not " + c.trunk + "." }));
		b.appendChild(document.createTextNode(" This is the trunk's current dash as last fetched. "));
		if (c.startedFrom) b.appendChild(document.createTextNode("You are in a worktree (" + c.startedFrom + "): open the main checkout, " + c.main + ", to edit. "));
		else { b.appendChild(document.createTextNode("To edit it, switch the main checkout to the trunk: ")); b.appendChild(el("code", { text: "git -C " + c.main + " switch " + c.trunk })); }
		$("notes").textContent = ""; $("notes").appendChild(b);
		var d = v.doc;
		if (!d) {
			var none = el("div", { class: "card" }, [el("p", { text: "No dash holds today (" + v.today + ")." })]);
			if (v.last) none.appendChild(el("p", { class: "muted", text: "The last one: " + v.last.title + ", " + v.last.start + " to " + v.last.end + "." }));
			if (v.next) none.appendChild(el("p", { class: "muted", text: "The next one planned: " + v.next.title + ", " + v.next.start + " to " + v.next.end + "." }));
			m.appendChild(none); return;
		}
		var card = el("article", { class: "card" });
		card.appendChild(render(d.body));
		m.appendChild(card);
		m.appendChild(linksView(d.links));
		var ef = Object.keys(d.efforts || {});
		if (ef.length) {
			var t = el("table", { class: "list" });
			ef.forEach(function (k) { t.appendChild(el("tr", {}, [el("td", { text: k }), el("td", { class: "muted", text: d.efforts[k] })])); });
			m.appendChild(el("section", {}, [el("h2", { text: "Efforts and their pilots" }), t]));
		}
	}

	function linksView(links) {
		var s = el("section", { class: "links" }, [el("h2", { text: "Commitments" })]);
		var any = false;
		TIERS.forEach(function (t) {
			var mine = links.filter(function (l) { return l.rel === t[0]; });
			if (!mine.length) return;
			any = true;
			var ul = el("ul");
			mine.forEach(function (l) {
				var name = l.url ? el("a", { href: l.target, target: "_blank", rel: "noopener noreferrer", text: l.title }) : el("span", { text: l.title, title: l.target });
				ul.appendChild(el("li", {}, [name, l.note ? el("span", { class: "muted", text: ": " + l.note }) : null, l.found ? null : el("span", { class: "muted", text: " (not found on the trunk)" })]));
			});
			s.appendChild(el("h3", { text: t[1] })); s.appendChild(ul);
		});
		if (!any) s.appendChild(el("p", { class: "muted", text: "No links yet." }));
		return s;
	}

	function sidebar(v) {
		var a = el("aside");
		var groups = [["planned", "Planned"], ["current", "Current"], ["past", "Past"]];
		groups.forEach(function (g) {
			var mine = v.dashes.filter(function (d) { return d.status === g[0]; });
			if (!mine.length) return;
			a.appendChild(el("h2", { text: g[1] }));
			var ul = el("ul");
			mine.forEach(function (d) {
				ul.appendChild(el("li", {}, [el("a", { href: "#", class: v.doc && v.doc.id === d.id ? "on" : "", onclick: function (e) { e.preventDefault(); if (confirmLeave()) load(d.id, false); } }, [d.title, el("small", { text: d.start + " to " + d.end })])]));
			});
			a.appendChild(ul);
		});
		a.appendChild(el("h2", { text: "New dash" }));
		var nd = v.newDefaults || { start: v.today, end: v.today };
		var s = el("input", { type: "date", id: "new-start", value: nd.start, "aria-label": "New dash start" });
		var e = el("input", { type: "date", id: "new-end", value: nd.end, "aria-label": "New dash end" });
		a.appendChild(el("div", { class: "row" }, [el("label", { text: "Start" }), s]));
		a.appendChild(el("div", { class: "row" }, [el("label", { text: "End" }), e]));
		a.appendChild(el("button", { id: "new", text: "New dash", onclick: function () {
			if (!confirmLeave()) return;
			busy(true); say("Making the dash...");
			call("POST", "/api/new", { start: s.value, end: e.value }).then(function (r) { busy(false); if (!r.ok) return say(r.error, "bad"); state.dirty = false; show(r); say("Made " + r.doc.name + " (a local commit; push the hero to share it).", "ok"); });
		} }));
		return a;
	}

	function confirmLeave() { return !state.dirty || window.confirm("Leave this dash? Your unsaved edits stay in this browser, kept for this version of it."); }
	function busy(b) { state.busy = b; ["save", "new", "refresh"].forEach(function (id) { var x = $(id); if (x) x.disabled = b || (id !== "refresh" && Boolean(state.view && state.view.saving)); }); }

	function snapshot() {
		var d = state.view.doc;
		return { body: state.editor ? state.editor.markdown() : d.body, title: $("f-title").value, start: $("f-start").value, end: $("f-end").value, efforts: effortsOut(), links: linksOut() };
	}
	function remember() {
		state.dirty = true;
		var d = state.view && state.view.doc; if (!d) return;
		try { localStorage.setItem(store(d), JSON.stringify(snapshot())); } catch (e) {}
		say("Unsaved edits (kept in this browser until you save).");
	}
	function effortsOut() { var o = {}; state.efforts.forEach(function (r) { var k = r.k.value.trim(), p = r.p.value.trim(); if (k && p) o[k] = p; }); return o; }
	function linksOut() { return state.links.map(function (r) { var t = r.target.value.trim(); var n = r.note.value.trim(); var l = { target: t, rel: r.rel.value }; if (n) l.note = n; return l; }).filter(function (l) { return l.target; }); }

	function effortRow(tbody, k, p) {
		var r = { k: el("input", { type: "text", value: k || "", placeholder: "effort", "aria-label": "Effort" }), p: el("input", { type: "text", value: p || "", placeholder: "pilot", "aria-label": "Pilot" }) };
		var tr = el("tr", {}, [el("td", {}, [r.k]), el("td", {}, [r.p]), el("td", {}, [el("button", { text: "Remove", onclick: function () { tbody.removeChild(tr); state.efforts.splice(state.efforts.indexOf(r), 1); remember(); } })])]);
		r.k.addEventListener("input", remember); r.p.addEventListener("input", remember);
		state.efforts.push(r); tbody.appendChild(tr);
	}
	function linkRow(tbody, l, picker) {
		var sel = el("select", { "aria-label": "Link target" }, [el("option", { value: "", text: "Pick an effort, goal or dive..." })]);
		var groups = {};
		picker.forEach(function (p) { var g = groups[p.kind] || (groups[p.kind] = el("optgroup", { label: p.kind === "effort" ? "Efforts" : p.kind === "goal" ? "Goals" : "Open dives" })); g.appendChild(el("option", { value: p.target, text: p.name + ": " + p.title })); });
		["effort", "goal", "dive"].forEach(function (k) { if (groups[k]) sel.appendChild(groups[k]); });
		sel.appendChild(el("option", { value: "@url", text: "An https: URL..." }));
		var target = el("input", { type: "text", value: l.target || "", placeholder: "kb/<id>.md or https://...", "aria-label": "Link target path or URL" });
		var known = picker.some(function (p) { return p.target === l.target; });
		sel.value = known ? l.target : l.target ? "@url" : "";
		if (known) target.classList.add("hidden");
		sel.addEventListener("change", function () { if (sel.value === "@url") { target.classList.remove("hidden"); target.value = ""; target.focus(); } else { target.classList.add("hidden"); target.value = sel.value; } remember(); });
		var rel = el("select", { "aria-label": "Tier" }); TIERS.forEach(function (t) { rel.appendChild(el("option", { value: t[0], text: t[1] })); }); rel.value = l.rel || "tier-1";
		var note = el("input", { type: "text", value: l.note || "", placeholder: "note", "aria-label": "Note" });
		var r = { target: target, rel: rel, note: note };
		[target, note].forEach(function (x) { x.addEventListener("input", remember); }); rel.addEventListener("change", remember);
		var tr = el("tr", {}, [el("td", {}, [sel, target]), el("td", {}, [rel]), el("td", {}, [note]), el("td", {}, [el("button", { text: "Remove", onclick: function () { tbody.removeChild(tr); state.links.splice(state.links.indexOf(r), 1); remember(); } })])]);
		state.links.push(r); tbody.appendChild(tr);
	}

	function onTrunk(v) {
		var m = $("main"); m.className = ""; m.textContent = "";
		var notes = $("notes"); notes.textContent = "";
		if (v.saving) notes.appendChild(el("div", { class: "banner", id: "saving-off", text: "Saving is off: " + v.saving.why + ". Your edits stay in this browser." }));
		m.appendChild(sidebar(v));
		var d = v.doc;
		var col = el("div");
		m.appendChild(col);
		if (!d) { col.appendChild(el("div", { class: "card" }, [el("p", { text: "No dash yet. Plan one with New dash." })])); return; }
		if (d.overlaps.length) notes.appendChild(el("div", { class: "banner", text: "This dash overlaps " + d.overlaps.map(function (o) { return o.name + " (" + o.start + " to " + o.end + ")"; }).join(", ") + ": on the days both hold, the later start is current." }));
		var kept = null;
		try { kept = JSON.parse(localStorage.getItem(store(d)) || "null"); } catch (e) {}
		var src = kept || { body: d.body, title: d.metaTitle || "", start: d.start, end: d.end, efforts: d.efforts, links: d.links };
		var form = el("div", { class: "card" });
		form.appendChild(el("div", { class: "row" }, [el("label", { for: "f-title", text: "Title" }), el("input", { type: "text", id: "f-title", value: src.title || "", maxlength: "80", placeholder: d.title, size: "40" }), el("label", { for: "f-start", text: "From" }), el("input", { type: "date", id: "f-start", value: src.start }), el("label", { for: "f-end", text: "to" }), el("input", { type: "date", id: "f-end", value: src.end }), el("span", { class: "muted", text: d.name + " (" + d.path + ")" })]));
		var tb = el("div", { class: "toolbar", role: "toolbar", "aria-label": "Formatting" });
		[["bold", "B", "Bold"], ["italic", "I", "Italic"], ["strike", "S", "Strikethrough"], ["code", "<>", "Inline code"], ["h2", "H2", "Heading 2"], ["h3", "H3", "Heading 3"], ["text", "\u00b6", "Paragraph"], ["bullets", "\u2022 List", "Bullet list"], ["numbers", "1. List", "Numbered list"], ["quote", "\u201c", "Quote"], ["undo", "Undo", "Undo"], ["redo", "Redo", "Redo"]].forEach(function (b) {
			tb.appendChild(el("button", { type: "button", text: b[1], title: b[2], "aria-label": b[2], onclick: function () { if (state.editor) state.editor.run(b[0]); } }));
		});
		form.appendChild(tb);
		var ed = el("div", { class: "editor md", id: "editor" });
		form.appendChild(ed);
		col.appendChild(form);
		var lt = el("tbody"); state.links = [];
		(src.links || []).filter(function (l) { return TIERS.some(function (t) { return t[0] === l.rel; }); }).forEach(function (l) { linkRow(lt, l, v.picker); });
		col.appendChild(el("section", {}, [el("h2", { text: "Commitments: what it links, by tier" }), el("table", { class: "list" }, [lt]), el("button", { type: "button", text: "Add a link", onclick: function () { linkRow(lt, { rel: "tier-1" }, v.picker); remember(); } })]));
		var et = el("tbody"); state.efforts = [];
		Object.keys(src.efforts || {}).forEach(function (k) { effortRow(et, k, src.efforts[k]); });
		col.appendChild(el("section", {}, [el("h2", { text: "Efforts and their pilots (katy:effort --assign reads these)" }), el("table", { class: "list" }, [et]), el("button", { type: "button", text: "Add an effort", onclick: function () { effortRow(et); remember(); } })]));
		col.appendChild(el("div", { class: "row" }, [el("button", { id: "save", class: "primary", text: "Save", onclick: save }), el("span", { class: "muted", text: "A save is a local commit through nosedive crud; push the hero to share it." })]));
		col.appendChild(el("div", { id: "conflict" }));
		["f-title", "f-start", "f-end"].forEach(function (id) { $(id).addEventListener("input", remember); });
		state.dirty = Boolean(kept);
		if (kept) say("Restored your unsaved edits to this version of the dash.");
		else {
			// Edits kept for an older version of this dash: it changed since. Show them beside it; drop nothing unasked.
			var older = null, olderKey = null;
			try {
				for (var i = 0; i < localStorage.length; i++) {
					var k = localStorage.key(i);
					if (k && k.indexOf("dash.unsaved:" + d.id + ":") === 0 && k !== store(d)) { older = JSON.parse(localStorage.getItem(k) || "null"); olderKey = k; }
				}
			} catch (e) {}
			if (older) later(function () { staleEdits(d, older, olderKey); });
		}
		if (state.editor) { state.editor.destroy(); state.editor = null; }
		window.DashEditor.create({ root: ed, markdown: src.body, onChange: function () { remember(); } }).then(function (x) { state.editor = x; });
		busy(false);
	}

	function save() {
		var d = state.view.doc;
		var body = snapshot();
		if (state.conflict) d = { id: d.id, hash: state.conflict.hash };
		busy(true); say("Saving...");
		call("POST", "/api/save", { id: d.id, hash: d.hash, body: body.body, title: body.title || null, start: body.start, end: body.end, efforts: body.efforts, links: body.links }).then(function (r) {
			busy(false);
			if (!r.ok && r.code === "conflict") return conflict(r);
			if (!r.ok) return say(r.error, "bad");
			try { localStorage.removeItem(store(state.view.doc)); } catch (e) {}
			state.dirty = false; state.conflict = null;
			show(r);
			say(r.saved.saved ? "Saved: a local commit " + String(r.saved.commit || "").slice(0, 7) + "; push the hero to share it." + (r.saved.overlaps.length ? " It overlaps " + r.saved.overlaps.map(function (o) { return o.name; }).join(", ") + "." : "") : "Nothing changed, so nothing was written.", "ok");
		});
	}

	function conflict(r) {
		var theirs = r.details && r.details.doc;
		say("This dash changed since you opened it. Your edits are kept, here and in this browser.", "bad");
		var box = $("conflict"); box.textContent = "";
		if (!theirs) return;
		state.conflict = theirs;
		var mine = snapshot();
		box.appendChild(el("div", { class: "banner bad" }, [el("strong", { text: "Changed since you opened it. " }), document.createTextNode("Its new version is beside your edits. Nothing of yours is dropped unless you choose so.")]));
		box.appendChild(el("div", { class: "split" }, [el("div", { class: "card" }, [el("h2", { text: "Its new version" }), render(theirs.body.replace(/^\s+/, ""))]), el("div", { class: "card" }, [el("h2", { text: "Your edits" }), render(mine.body)])]));
		box.appendChild(el("div", { class: "row" }, [
			el("button", { text: "Save mine over it (replaces its new version)", onclick: function () { save(); } }),
			el("button", { text: "Take its version (drops my edits)", onclick: function () { if (!window.confirm("Drop your edits and load its new version?")) return; try { localStorage.removeItem(store(state.view.doc)); } catch (e) {} state.dirty = false; state.conflict = null; load(state.view.doc.id, false); } }),
		]));
	}

	function later(fn) { Promise.resolve().then(fn); }
	function staleEdits(d, older, olderKey) {
		say("You have unsaved edits to an older version of this dash; it changed since.", "bad");
		var box = $("conflict"); box.textContent = "";
		box.appendChild(el("div", { class: "banner bad" }, [el("strong", { text: "Changed since you opened it. " }), document.createTextNode("Your unsaved edits, kept in this browser, are beside its new version.")]));
		box.appendChild(el("div", { class: "split" }, [el("div", { class: "card" }, [el("h2", { text: "Its new version" }), render(d.body)]), el("div", { class: "card" }, [el("h2", { text: "Your edits" }), render(older.body || "")])]));
		box.appendChild(el("div", { class: "row" }, [
			el("button", { text: "Put my edits back (a save then replaces its new version)", onclick: function () {
				try { localStorage.setItem(store(d), JSON.stringify(older)); localStorage.removeItem(olderKey); } catch (e) {}
				show(state.view);
			} }),
			el("button", { text: "Drop my edits", onclick: function () { if (!window.confirm("Drop your unsaved edits for good?")) return; try { localStorage.removeItem(olderKey); } catch (e) {} box.textContent = ""; say(""); } }),
		]));
		box.scrollIntoView();
	}

	function show(v) {
		state.view = v; state.open = v.doc ? v.doc.id : null;
		header(v);
		if (v.mode === "trunk") onTrunk(v); else offTrunk(v);
	}
	function load(id, fetchTrunk) {
		busy(true); say(fetchTrunk ? "Fetching the trunk..." : "");
		var p = fetchTrunk ? call("POST", "/api/refresh", { id: id }) : call("GET", "/api/view" + (id ? "?id=" + encodeURIComponent(id) : ""));
		p.then(function (v) { busy(false); if (!v.ok) return say(v.error, "bad"); show(v); if (fetchTrunk) say(""); }, function (e) { busy(false); say("Dash isn't answering: " + e, "bad"); });
	}
	window.addEventListener("beforeunload", function (e) { if (state.dirty) { e.preventDefault(); e.returnValue = ""; } });
	load(null, true);
})();
`;

/** The page's HTML for one response: its nonce on every script, its base for every URL, its key for writes. */
export function page(o: PageOpts): string {
	const n = esc(o.nonce);
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dash</title>
<style>${STYLE}</style>
</head>
<body>
<header class="top" id="top"><h1>Dash</h1><span class="spacer"></span><button id="refresh" disabled>Refresh</button></header>
<div id="notes"></div>
<main id="main"></main>
<div class="status" id="status" role="status" aria-live="polite" style="padding: 0 16px 16px"></div>
<script type="application/json" id="dash-boot">${scriptJson({ base: o.base, key: o.pageKey, mounted: o.mounted })}</script>
<script nonce="${n}" src="${esc(o.base)}vendor/marked.js"></script>
<script nonce="${n}" src="${esc(o.base)}vendor/purify.js"></script>
<script nonce="${n}" src="${esc(o.base)}vendor/dash-editor.js"></script>
<script nonce="${n}">${CLIENT}</script>
</body>
</html>
`;
}
