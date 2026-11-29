/* Manny's Sing-Along TV, the page's side (videos.js has the videos themselves, and the Sing-Along room of the game itself uses them too).
 *
 * Manny (2.0.6's Flash application) has a TV in its Workshop whose eight buttons played songs from Disney's streaming server, which is gone.  The videos of the
 * `videos/` folder (and the ones added with the "Videos..." button) go on that TV instead:
 *  - mannyfix.js changes the TV's movie: it hides its own eight buttons, and it tells the page (by asking for made-up addresses that main.js answers itself and passes on here,
 *    see signal()) when its scene is up (pto-tv-up), when its X button is pressed (pto-tv-stop) and when the TV is left (pto-tv-down);
 *  - while the TV is up, this module lays eight buttons of its own over the TV's screen, exactly where the movie's own buttons were, each with the picture of a video (the same
 *    pictures as in the room); with more than eight videos there are pages, with two arrows in the free places of the middle row;
 *  - a click plays the video in the page's own player (videos.js: open) on the TV's screen, where the movie put its own video; the X button of the TV, Esc, the end of the video and
 *    leaving the TV stop it, and the buttons are there again;
 *  - Manny draws its mouse arrow inside the movie, under everything on the page: over a button or the video it would be hidden, or stick out beside it like a ghost.  So while the
 *    mouse is over one of this module's things the movie's mouse is parked far outside its stage (a pointer move that Ruffle gets from here), and the page draws Manny's arrow itself
 *    over the buttons and the video: the same picture (the 72 x 66 bitmap that the movie embeds as its "CURSOR", read from the movie's own file when it comes by: readArrow), with its
 *    corner at the mouse, which is where the movie puts it.  The browser's own arrow is hidden there.  When the mouse leaves, the movie's mouse is put where the real one is, and the
 *    page's arrow goes a moment later, so that there is never a gap.  (If the picture cannot be read, the browser's own arrow shows, a hand over the buttons.)
 *  - A browser that draws in software (graphics acceleration is off in its settings, or there is no usable graphics card) can leave black patches in the movie's picture: the picture of a
 *    movie that Ruffle draws with WebGL is upside down for the browser's compositor, and where an opaque thing of the page lies over it (a button, the video) the compositor leaves out
 *    the mirror image of that thing, about the middle of the picture, and draws black there.  (The Sing-Along TV's buttons showed up as black squares one row of buttons lower.)  The layer
 *    of this module is clipped with rounded corners, which makes the browser draw it on its own, apart from the movie's picture (no patches then), and the buttons' pictures are not
 *    "opaque" for the browser; and, where the browser draws in software, a cover in the TV's own colour lies under the buttons over the TV's glass (the plain part of its screen), as high above the middle
 *    as it is deep below it, which covers any patch that is left, except for the last few pixels of the patches under the buttons of the bottom row, where the TV's rim begins (see wantGlass and GLASS;
 *    ?tvglass=on|off decides it by hand).
 * Nothing here happens in a game without Manny, or with ?nomannyfix: the TV's movie is the one thing that asks for the addresses. */
(function (G) {
  'use strict';
  const V = G.PTOVideos, doc = G.document;
  if (!V || !doc) return;                              // (videos.js is loaded first)
  const P = G.PTOMannyTV = {};

  /* The TV's own picture (the movie is 800 x 600, the same as the game): where its eight buttons were (the movie reported its buttons' bounds: btnOne 120,118,128,96 ... btnNine
   * 450,368,128,96; the fourth place is empty), and where it puts the video it plays (VIDEO_X 110, VIDEO_Y 110, 480 x 360 in its code). */
  const STAGE = { w: 800, h: 600 };
  const SLOT = { w: 128, h: 96 };
  const SLOTS = [[120, 118], [285, 118], [450, 118], [202, 243], [367, 243], [120, 368], [285, 368], [450, 368]];
  const VIDEO = { x: 110, y: 110, w: 480, h: 360 };
  const PREV = { x: 135, y: 265, w: 52, h: 52 }, NEXT = { x: 510, y: 265, w: 52, h: 52 }, POS = { x: 332, y: 276, w: 34, h: 30 };      // (pages: the free places of the middle row)
  const PER_PAGE = SLOTS.length;
  /* The TV's glass: the part of the screen in the TV's picture that is all of one colour, rgb(67,77,52), and keeps clear of the TV's rim: x 121 .. 577 and y 121 .. 479 of the 800 x 600 (the colour reaches
   * from 109 to 481 in the middle, but its lower edge rises to 479.7 at the ends, where the screen's corners are, and the rim has a dark edge: a cover that went on to 482, where the buttons' mirror images end,
   * would paint over it), as high above the middle of the picture as it is deep below it (121 + 479 = 600), so that its own mirror image is itself.  The buttons lie in it. */
  const GLASS = { x: 121, y: 121, w: 456, h: 358 };
  P.geometry = { STAGE, SLOT, SLOTS, VIDEO, PREV, NEXT, POS, GLASS };

  let cfg = { layer: null, cvs: null, host: () => null, note: () => { }, muted: () => false, notice: () => { }, glass: '' };
  let wired = false, root = null, slots = [], prevB = null, nextB = null, posEl = null, noteEl = null, glass = null;
  let glassWanted = null, gfx = null;                  // glassWanted: the answer of wantGlass (asked once); gfx: what the browser says about its graphics { gl, name }
  let page = 0, pages = 1, vid = null, queued = 0, noSoundTimer = 0;
  const hot = new Set();                               // the things of this module that the mouse is over
  let parked = false, lastPt = null;                   // parked: the movie's mouse is outside its stage; lastPt: where the real mouse was last seen on one of our things
  let arrowSprite = null, cur = null, leaveTimer = 0, hideTimer = 0;      // Manny's arrow: its picture { w, h, canvas }; the canvas that shows it over our things; the timers of the way out
  const note = s => { try { cfg.note(s); } catch (e) { /* ignore */ } };
  const el = (tag, cls) => { const e = doc.createElement(tag); if (cls) e.className = cls; return e; };
  const box = (e, r) => { const s = e.style; s.left = (r.x / STAGE.w * 100) + '%'; s.top = (r.y / STAGE.h * 100) + '%'; s.width = (r.w / STAGE.w * 100) + '%'; s.height = (r.h / STAGE.h * 100) + '%'; };

  P.init = o => {
    cfg = Object.assign(cfg, o || {});
    if (!wired) { wired = true; V.onChange(() => schedule()); }
  };

  /* ------------------------------------------------------------------------------------------ the movie's mouse */
  function flashCanvas() {
    const h = cfg.host(), sr = h && h.el && h.el.shadowRoot;
    return sr ? sr.querySelector('canvas') : null;
  }
  function moveFlash(x, y) {                           // a pointer move on Ruffle's own canvas: Ruffle takes it for the mouse (Manny's arrow and the buttons' rollovers follow it)
    const cv = flashCanvas(); if (!cv) return false;
    try {
      cv.dispatchEvent(new G.PointerEvent('pointermove', { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 0, view: G }));
      return true;
    } catch (e) { return false; }
  }
  function park() {
    if (parked) return;
    const cv = flashCanvas(); if (!cv) return;
    const r = cv.getBoundingClientRect();
    if (moveFlash(r.left - r.width, r.top - r.height)) parked = true;      // (far to the upper left of the stage: the arrow is out of sight)
  }
  function unpark() {
    if (!parked) return;
    parked = false;
    if (lastPt) moveFlash(lastPt.x, lastPt.y);
  }
  /** a thing the mouse is over is "hot": the movie's mouse stays parked while any is */
  function wire(e) {
    e.addEventListener('pointerenter', ev => { if (ev.pointerType === 'touch') return; lastPt = { x: ev.clientX, y: ev.clientY }; hot.add(e); entering(); });
    e.addEventListener('pointermove', ev => { if (ev.pointerType !== 'touch') lastPt = { x: ev.clientX, y: ev.clientY }; });
    e.addEventListener('pointerleave', ev => { lastPt = { x: ev.clientX, y: ev.clientY }; hot.delete(e); if (!hot.size) leaving(); });
  }
  const forget = e => { hot.delete(e); if (!hot.size) leaving(); };          // (a thing that is taken away under the mouse sends no pointerleave)
  /** the mouse is on one of our things: the movie's mouse goes out of sight, Manny's arrow is drawn by the page */
  function entering() {
    clearTimeout(leaveTimer); clearTimeout(hideTimer); leaveTimer = hideTimer = 0;
    park();
    if (lastPt) arrowAt(lastPt.x, lastPt.y);
  }
  /** the mouse is on none of our things any more (it may be on the next one in a moment: this waits a little): the movie's mouse comes back to the real one, and once the movie has drawn
   * its arrow there (a frame or two) the page's goes */
  function leaving() {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => {
      leaveTimer = 0; if (hot.size) return;
      unpark();
      clearTimeout(hideTimer); hideTimer = setTimeout(() => { hideTimer = 0; if (!hot.size) arrowOff(); }, ARROW_LINGER_MS);
    }, 30);
  }

  /* ------------------------------------------------------------------------------------------ Manny's arrow */
  const ARROW_LINGER_MS = 90;                          // how long the page's arrow stays after the movie's is back
  const latin1 = (b, from, to) => { let t = ''; for (let i = from; i < to; i++) t += String.fromCharCode(b[i]); return t; };
  async function inflate(u8) {
    const ds = new G.DecompressionStream('deflate');                               // (a zlib stream)
    return new Uint8Array(await new G.Response(new G.Blob([u8]).stream().pipeThrough(ds)).arrayBuffer());
  }
  /** Manny's mouse arrow, from a movie of Manny's (SingalongVideos.swf, as the game has it or as the page serves it): the bitmap that the movie's symbol table names ...CURSOR (a
   * DefineBitsLossless2 of 32-bit pixels, blue ... alpha premultiplied) -> { w, h, data (RGBA, top row first) }, or null when the movie has no such picture.  The movie puts the picture's
   * corner at the mouse: the corner is the arrow's tip. */
  P.readArrow = async u8 => {
    try {
      u8 = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8);
      const sig = latin1(u8, 0, 3);
      if (sig !== 'FWS' && sig !== 'CWS') return null;
      if (sig === 'CWS' && typeof G.DecompressionStream !== 'function') return null;
      const body = sig === 'FWS' ? u8.subarray(8) : await inflate(u8.subarray(8));
      let i = Math.ceil((5 + 4 * (body[0] >> 3)) / 8) + 4, id = -1;                  // (after the frame size, the frame rate and the frame count)
      const bitmaps = new Map();
      while (i + 2 <= body.length) {
        const h = body[i] | (body[i + 1] << 8), code = h >> 6; let len = h & 63; i += 2;
        if (len === 63) { len = (body[i] | (body[i + 1] << 8) | (body[i + 2] << 16) | (body[i + 3] << 24)) >>> 0; i += 4; }
        if (code === 0 || i + len > body.length) break;
        if (code === 76) {                                                          // SymbolClass: a count, then (character id, name) for each
          let n = body[i] | (body[i + 1] << 8), j = i + 2;
          for (; n > 0 && j + 2 < i + len; n--) {
            const tid = body[j] | (body[j + 1] << 8); j += 2; let e = j; while (e < i + len && body[e]) e++;
            if (id < 0 && /(^|[._])CURSOR$/.test(latin1(body, j, e))) id = tid;
            j = e + 1;
          }
        } else if (code === 36 && len >= 7) bitmaps.set(body[i] | (body[i + 1] << 8), [i, i + len]);      // DefineBitsLossless2: id, format, width, height, then the pixels (zlib)
        i += len;
      }
      const tag = bitmaps.get(id);
      if (id < 0 || !tag) return null;
      const at = tag[0], fmt = body[at + 2], w = body[at + 3] | (body[at + 4] << 8), h = body[at + 5] | (body[at + 6] << 8);
      if (fmt !== 5 || !w || !h || w > 512 || h > 512) return null;
      const raw = await inflate(body.subarray(at + 7, tag[1]));
      if (raw.length < w * h * 4) return null;
      const data = new Uint8ClampedArray(w * h * 4);
      for (let k = 0; k < w * h; k++) {                                              // ARGB, colours multiplied by the alpha -> RGBA, as a canvas wants it
        const a = raw[k * 4], o = k * 4;
        if (a) { data[o] = Math.min(255, Math.round(raw[o + 1] * 255 / a)); data[o + 1] = Math.min(255, Math.round(raw[o + 2] * 255 / a)); data[o + 2] = Math.min(255, Math.round(raw[o + 3] * 255 / a)); data[o + 3] = a; }
      }
      return { w, h, data };
    } catch (e) { return null; }
  };
  /** the arrow's picture is known ({ w, h, data (RGBA) }): from now on the buttons and the video show it (and the browser's own arrow is hidden there) */
  P.setArrow = t => {
    if (!t || !t.w || !t.h || !doc) return false;
    const c = doc.createElement('canvas'); c.width = t.w; c.height = t.h;
    c.getContext('2d').putImageData(new G.ImageData(t.data, t.w, t.h), 0, 0);
    arrowSprite = { w: t.w, h: t.h, canvas: c };
    note('[videos] Manny\'s mouse arrow (' + t.w + 'x' + t.h + ') is ready to be drawn over the TV');
    addArrow();
    return true;
  };
  /** a movie of Manny's came by (its bytes): its arrow is read, once */
  let arrowFrom = null;
  P.movie = bytes => {
    if (arrowSprite || arrowFrom || !bytes) return;
    arrowFrom = P.readArrow(bytes).then(t => {
      if (t) P.setArrow(t); else { arrowFrom = null; note('[videos] Manny\'s mouse arrow could not be read from the TV\'s movie: over the buttons and the video the browser\'s own arrow shows'); }
    }, () => { arrowFrom = null; });
  };
  function addArrow() {
    if (!root || !arrowSprite || cur) return;
    cur = el('canvas', 'mtvCursor'); cur.width = arrowSprite.w; cur.height = arrowSprite.h; cur.getContext('2d').drawImage(arrowSprite.canvas, 0, 0);
    cur.style.width = (arrowSprite.w / STAGE.w * 100) + '%'; cur.style.height = (arrowSprite.h / STAGE.h * 100) + '%';
    cur.hidden = true; root.append(cur); root.classList.add('arrow');             // (from now on the browser's own arrow is hidden over our things)
    if (hot.size && lastPt) arrowAt(lastPt.x, lastPt.y);
  }
  /** draw the arrow with its corner at the mouse (client pixels); from then on it follows the mouse (track) until arrowOff */
  let arrowOn = false;
  function arrowAt(x, y) {
    if (!cur || !root) return;
    const r = root.getBoundingClientRect();
    cur.style.transform = 'translate(' + (x - r.left) + 'px,' + (y - r.top) + 'px)';
    cur.hidden = false; arrowOn = true;
  }
  function arrowOff() { arrowOn = false; if (cur) cur.hidden = true; }

  /** Every move of the mouse on the page while the TV is up, seen before anything else sees it: (1) where the mouse is, for the places that need to know when the mouse does not move (the
   * movie's mouse is put back where it is; the page changes under it: settle); (2) the page's arrow follows it; (3) what is "under the mouse" is made right when
   * it is not: a thing that is still taken for it when it is not (it was taken away, or the mouse left the window, and nobody said so) is let go, and one that the mouse is over without
   * anyone having noticed is taken.  The enter and leave events come first, so normally there is nothing to do. */
  const OURS = '.mtvSlot, .mtvPage, .mtvVideo, .mtvGlass';
  let tracking = false;
  function track(ev) {
    if (!ev.isTrusted || ev.pointerType === 'touch') return;                    // (not the pointer moves that moveFlash makes up for the movie: they come by here too)
    lastPt = { x: ev.clientX, y: ev.clientY };
    const t = ev.target && ev.target.closest ? ev.target.closest(OURS) : null;
    if (t) { if (!hot.has(t) || hot.size > 1) { hot.clear(); hot.add(t); entering(); } }     // (over a thing of ours that nobody noticed: the browser's arrow is hidden there, so the page's must be)
    else if (hot.size) { hot.clear(); leaving(); }
    if (arrowOn) arrowAt(ev.clientX, ev.clientY);
  }
  /** the page changed under a mouse that did not move (a video starts or ends, the buttons come back): the browser says what is under the mouse only when the mouse moves, so look */
  function settle() {
    if (!root || !lastPt) return;
    let t = null;
    try { const e = doc.elementFromPoint(lastPt.x, lastPt.y); t = e && e.closest ? e.closest(OURS) : null; } catch (e) { /* ignore */ }
    if (t && !root.contains(t)) t = null;
    if (t) { if (!hot.has(t) || hot.size > 1) { hot.clear(); hot.add(t); } entering(); }
    else if (hot.size) { hot.clear(); leaving(); }
  }

  /* ------------------------------------------------------------------------------------------ the glass */
  /** what the browser says about the graphics it draws WebGL with (the name of the graphics card, or of the software that stands in for it): { gl: false } where there is no WebGL at all, { gl: true, name } */
  function graphics() {
    if (gfx) return gfx;
    gfx = { gl: null, name: '' };
    try {
      const c = doc.createElement('canvas'), g = c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl');
      if (!g) gfx.gl = false;
      else {
        gfx.gl = true;
        const x = g.getExtension('WEBGL_debug_renderer_info');
        gfx.name = String((x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)) || '').slice(0, 200);
        try { const l = g.getExtension('WEBGL_lose_context'); if (l) l.loseContext(); } catch (e) { /* ignore */ }
      }
    } catch (e) { gfx.gl = null; }
    return gfx;
  }
  const SOFTWARE = /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render|mesa offscreen|\bwarp\b|virgl/i;             // (the names of the software that draws when there is no graphics card, or the browser may not use it)
  const A_CARD = /nvidia|geforce|quadro|radeon|\bamd\b|\bati\b|intel|apple|adreno|\bmali|qualcomm|powervr|snapdragon|videocore|tegra/i;
  /** does this TV get its glass (the cover under the buttons)?  Where the browser draws in software it does (the name of the graphics says so); with a graphics card that is named, it does not; where the name
   * is not known, it does (the glass is the TV's own colour: it cannot be seen where there is nothing to cover); without WebGL it does not (Ruffle draws with a canvas then, which the browser's compositor
   * does not turn upside down).  ?tvglass=on / off says it by hand. */
  function wantGlass() {
    if (glassWanted !== null) return glassWanted;
    const o = String(cfg.glass || '').toLowerCase(), g = graphics();
    glassWanted = o === 'on' ? true : o === 'off' ? false : g.gl === false ? false : SOFTWARE.test(g.name) ? true : !A_CARD.test(g.name);
    note('[videos] Manny\'s TV: the browser\'s graphics are ' + (g.gl === false ? 'not WebGL' : '"' + (g.name || 'unknown') + '"') + (SOFTWARE.test(g.name) ? ' (drawn in software)' : '') +
      (o === 'on' || o === 'off' ? '; ?tvglass=' + o : '') + ': the glass cover under the buttons is ' + (glassWanted ? 'on' : 'off'));
    return glassWanted;
  }

  /* ------------------------------------------------------------------------------------------ the buttons */
  function layout() {
    if (!root || !cfg.layer || !cfg.cvs) return;
    const l = cfg.layer.getBoundingClientRect(), c = cfg.cvs.getBoundingClientRect();
    if (!c.width) return;
    const s = root.style;
    s.left = (c.left - l.left) + 'px'; s.top = (c.top - l.top) + 'px'; s.width = c.width + 'px'; s.height = c.height + 'px';
    s.fontSize = (c.width / STAGE.w * 16) + 'px';
    if (arrowOn && lastPt) arrowAt(lastPt.x, lastPt.y);                          // (the picture moved or changed its size under a mouse that did not: the arrow is put at the mouse again)
  }
  P.relayout = () => layout();

  function drawSlot(s) { if (s.it) V.drawSlot(s.cv, s.it, s.lit); }
  function build() {
    root = el('div', 'mtv'); root.setAttribute('role', 'group'); root.setAttribute('aria-label', 'Your videos');
    if (wantGlass()) {                                 // (first, so that everything else is above it)
      glass = el('div', 'mtvGlass'); glass.setAttribute('aria-hidden', 'true'); box(glass, GLASS);
      glass.addEventListener('mousedown', ev => ev.preventDefault());           // (the same as for the buttons: a click must not take the keyboard away from the game)
      wire(glass); root.append(glass);
    }
    slots = SLOTS.map((p, k) => {
      const b = el('button', 'mtvSlot'), cv = el('canvas'), s = { k, b, cv, it: null, lit: false };
      b.type = 'button'; box(b, { x: p[0], y: p[1], w: SLOT.w, h: SLOT.h }); cv.width = SLOT.w * 2; cv.height = SLOT.h * 2; b.append(cv);
      b.addEventListener('mousedown', ev => ev.preventDefault());           // (a click must not take the keyboard away from the game)
      b.addEventListener('click', () => { if (s.it) play(s.it); });
      b.addEventListener('pointerenter', () => { s.lit = true; drawSlot(s); }); b.addEventListener('pointerleave', () => { s.lit = false; drawSlot(s); });
      b.addEventListener('focus', () => { s.lit = true; drawSlot(s); }); b.addEventListener('blur', () => { s.lit = false; drawSlot(s); });
      wire(b); root.append(b);
      return s;
    });
    const arrow = (cls, r, label, d) => {
      const b = el('button', 'mtvPage ' + cls); b.type = 'button'; box(b, r); b.title = label; b.setAttribute('aria-label', label);
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (d < 0 ? 'M15 4.5 7.5 12 15 19.5' : 'M9 4.5 16.5 12 9 19.5') + '" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      b.addEventListener('mousedown', ev => ev.preventDefault());
      b.addEventListener('click', () => turn(d));
      wire(b); root.append(b); return b;
    };
    prevB = arrow('mtvPrev', PREV, 'Earlier videos', -1); nextB = arrow('mtvNext', NEXT, 'More videos', 1);
    posEl = el('div', 'mtvPos'); box(posEl, POS); posEl.setAttribute('aria-live', 'polite'); root.append(posEl);
    noteEl = el('div', 'mtvNote'); box(noteEl, { x: 120, y: 118, w: 458, h: 346 });
    noteEl.innerHTML = '<p><b>No videos yet</b></p><p>Put video files (.mp4 or .webm) into the <i>videos</i> folder next to this page, or press <i>Videos…</i> under the game.</p>';
    root.append(noteEl);
    cfg.layer.appendChild(root); layout(); addArrow();
    if (!tracking) { tracking = true; doc.addEventListener('pointermove', track, true); }
  }

  let rafId = 0;
  function schedule() {                                // (pictures arrive one after the other: one redraw for all of those that come together)
    if (!root || rafId) return;
    rafId = (G.requestAnimationFrame || (f => G.setTimeout(f, 16)))(() => { rafId = 0; render(); });
  }
  function render() {
    if (!root) return;
    const items = V.items();
    pages = Math.max(1, Math.ceil(items.length / PER_PAGE)); if (page >= pages) page = pages - 1; if (page < 0) page = 0;
    for (const s of slots) {
      const it = items[page * PER_PAGE + s.k] || null;
      s.it = it; s.b.hidden = !it;
      if (it) { drawSlot(s); s.b.title = it.title; s.b.setAttribute('aria-label', 'Play ' + it.title); }
      else if (hot.has(s.b)) forget(s.b);
    }
    const many = pages > 1;
    prevB.hidden = nextB.hidden = posEl.hidden = !many;
    prevB.disabled = page === 0; nextB.disabled = page === pages - 1;
    posEl.textContent = (page + 1) + '/' + pages; posEl.title = 'Videos ' + (page * PER_PAGE + 1) + ' to ' + Math.min(items.length, (page + 1) * PER_PAGE) + ' of ' + items.length;
    noteEl.hidden = items.length > 0;
    root.classList.toggle('playing', !!vid);
  }
  function turn(d) {
    const n = Math.min(pages - 1, Math.max(0, page + d)); if (n === page) return;
    page = n; render();
  }

  /* ------------------------------------------------------------------------------------------ playing */
  function play(it) {
    if (!root) return;
    closeVideo('another video was picked', true);
    let me = null;
    const o = V.open(it.id, { muted: () => cfg.muted(), nativeCursor: true, onEnd: why => { if (vid && vid === me) closeVideo(why, false); } }, VIDEO);
    if (!o) { cfg.notice('That video is not in the list any more.'); note('[videos] Manny\'s TV: ' + it.file + ' is not in the list any more'); render(); return; }
    me = vid = { el: o.el, api: o.api, it };
    o.el.classList.add('mtvVideo'); box(o.el, VIDEO); wire(o.el);
    root.append(o.el); root.classList.add('playing');
    note('[videos] Manny\'s TV plays "' + it.file + '"');
    for (const s of slots) if (hot.has(s.b)) hot.delete(s.b);   // (the buttons are hidden now)
    settle();                                                    // (and the mouse is over the video, if over anything: the browser says so only when the mouse moves)
  }
  function closeVideo(why, again) {
    const v = vid; if (!v) return false;
    vid = null;
    try { v.api.dispose(); } catch (e) { /* ignore */ }
    try { v.el.remove(); } catch (e) { /* ignore */ }
    forget(v.el);
    note('[videos] Manny\'s TV: "' + v.it.file + '" stopped (' + why + ')');
    if (!again && root) { root.classList.remove('playing'); render(); settle(); }
    return true;
  }

  /* ------------------------------------------------------------------------------------------ what the page tells us */
  function up() {
    const h = cfg.host();
    if (!h) { note('[videos] Manny\'s TV says it is up, but no Manny movie is on show: ignored'); return; }
    if (root) down('the TV came up again');
    page = 0; build(); render(); settle();
    const n = V.items().length;
    note('[videos] Manny\'s TV is up: ' + n + ' video(s) on ' + pages + ' page(s)');
    if (!n) { clearTimeout(noSoundTimer); noSoundTimer = setTimeout(() => { if (root) V.noVideos().catch(() => { }); }, 1000); }      // (the TV has to fade in first)
  }
  function down(why) {
    clearTimeout(noSoundTimer);
    if (!root) return;
    closeVideo(why, true);
    for (const e of Array.from(hot)) hot.delete(e);
    clearTimeout(leaveTimer); clearTimeout(hideTimer); leaveTimer = hideTimer = 0;
    arrowOff(); unpark();
    lastPt = null;                                                               // (nobody watches the mouse any more: where it was is not known when the TV comes up again, until it moves)
    if (tracking) { tracking = false; doc.removeEventListener('pointermove', track, true); }
    try { root.remove(); } catch (e) { /* ignore */ }
    root = null; cur = null; slots = []; prevB = nextB = posEl = noteEl = glass = null; rafId = 0;
    note('[videos] Manny\'s TV is gone (' + why + ')');
  }
  /** main.js: the movie asked for pto-tv-up / pto-tv-stop / pto-tv-down */
  P.signal = kind => {
    if (kind === 'up') up();
    else if (kind === 'down') down('the TV was left');
    else if (kind === 'stop') { if (!closeVideo('the TV\'s X button', false) && root) render(); }
  };
  /** main.js: a Flash movie came or went; the buttons go when Manny is not on show any more */
  P.check = () => { if (root && !cfg.host()) down('Manny is not on show any more'); };
  /** Esc: it stops a video that is playing (and that is all it does then); true when it did */
  P.escape = () => closeVideo('Esc', false);
  P.visible = on => { if (!vid) return; try { if (on) vid.api.resume(); else vid.api.suspend(); } catch (e) { /* ignore */ } };
  P.setMuted = on => { if (vid) { try { vid.api.volume = on ? 0 : 1; } catch (e) { /* ignore */ } } };
  P.info = () => ({ up: !!root, page, pages, playing: vid ? vid.it.file : null, parked, hot: hot.size, slots: slots.map(s => s.it ? s.it.file : null),
    arrow: !arrowSprite ? 'none' : !cur ? 'ready' : cur.hidden ? 'hidden' : 'shown', arrowSize: arrowSprite ? { w: arrowSprite.w, h: arrowSprite.h } : null,
    glass: glassWanted === null ? 'not asked' : glassWanted ? (glass ? 'on' : 'on (TV is down)') : 'off', graphics: gfx ? gfx.name || (gfx.gl === false ? 'no WebGL' : 'unknown') : 'not asked' });
})(typeof globalThis !== 'undefined' ? globalThis : this);
