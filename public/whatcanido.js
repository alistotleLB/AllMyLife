/*
 * "What can I do?": the big things AllMyLife can do, one at a time. A window over the faded timeline, with the
 * features as a list on the left and the chosen one on the right: its sentence on top, a picture and its button(s). The first-run
 * tour ends here; later it opens from the ⋯ menu. It never opens by itself after an update, and never moves on by itself.
 *
 * Ali's rule: this list stays current. When a big feature is added, renamed, changed or removed, change FEATURES (and its
 * picture) in the same commit. What is on it and why: docs/mockups/what-can-i-do/plan.md.
 *
 * The pictures are drawn here, live, in the app's own colours (so they follow light and dark), from a made-up life:
 * the photos and covers in example/ and the app's own map. Nothing in them comes from the user's timeline.
 *
 * app.js starts it once with LLWhatCan.init(host); host holds what it shares with the app, and host.go what the
 * buttons do.
 */
(function () {
  'use strict';

  // Marks of its own for the list, in the same line style as the layers' icons.
  const MARKS = {
    comment: 'M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-7L7.5 20.5v-4H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5zM8 9h8M8 12.5h5',
    back: 'M4 5v4.5h4.5M4.4 9.5A8.5 8.5 0 1 1 3.6 13M12 7.5V12l3 2',
  };
  const pic = (name, cls = '') => `<img${cls ? ` class="${cls}"` : ''} src="example/${name}.webp" alt="" draggable="false">`;

  function init(host) {
    const { $, $$, esc, glyph, platform } = host;
    const el = $('#whatWin');
    const W = { open: false, at: 0, after: null, turn: 0, opener: null, back: '' };

    // ─── the features: the words (Ali's), the picture, and what each button does ───
    const FEATURES = [
      {
        id: 'memories', mark: 'star', color: '#a96a08', title: 'Create your memories',
        text: 'Tag the people and the place, add photos, and put each memory on a layer, such as home, school or work.',
        acts: [['memory', 'Add a memory']], art: artMemories,
      },
      {
        id: 'photos', mark: 'camera', color: '#23794a', title: 'Keep your photos, videos and documents together',
        text: 'Your Personal Media Library, in the order you lived it. Tag who is in a photo, and find them all again. Contracts, letters and certificates have a place of their own in it. It also finds duplicate photos and videos, so you keep the best ones.',
        // The browser version has no folder import: there, photos are chosen one by one. (Duplicates: once there is something to compare.)
        acts: [host.canImport() ? ['import', 'Add photos, videos and documents'] : ['photos', 'Add photos'], ['dupes', 'Find duplicates']], art: artPhotos,
      },
      {
        id: 'titles', mark: 'film', color: '#c8452f', title: 'Remember what you watched, played and heard',
        text: 'Movies, series, games and songs in your Entertainment Library.',
        acts: [['titles', 'Open Entertainment Library']], art: artTitles,
      },
      {
        id: 'map', mark: 'pin', color: '#1b7f97', title: 'See your life on a map',
        text: 'Every place you have lived in or visited.',
        acts: [['map', 'Open the map']], art: artMap,
      },
      {
        id: 'social', mark: 'comment', color: '#b5386e', title: 'Bring in your social media',
        text: 'Years of posts from Facebook, Instagram, X and Tumblr, each on the day it happened.',
        acts: [['social', 'Import from social media']], art: artSocial,
      },
      {
        id: 'back', mark: 'back', color: '#7b4fc9', title: 'Look back in different ways',
        text: 'Play it as a slideshow, see what happened on this day, open any year of your life, or view it all in numbers.',
        acts: [['play', 'Play'], ['otd', 'On this day'], ['life', 'What was my life like in…'], ['stats', 'Your life in numbers']], art: artBack,
      },
    ];

    // ─── the pictures ───
    // Each is drawn for a stage at least 1000 × 560 and made to fit the real one (fitArt), so its sizes are plain pixels.
    const stem = (d, color) => `<svg class="wc-gl" viewBox="0 0 24 24" aria-hidden="true"${color ? ` style="color:${color}"` : ''}><path d="${MARKS[d] || glyph(d)}"/></svg>`;

    // Four layers, and one memory of the last one open under them, so it hides nothing.
    function artMemories() {
      const from = 2013.3;
      const span = 14;
      const x = (y) => (((y - from) / span) * 100).toFixed(2);
      const bar = (a, b, name) => `<span class="wc-bar" style="left:${x(a)}%;width:${(((b - a) / span) * 100).toFixed(2)}%"><b>${name}</b></span>`;
      const spot = (y, name, photo, cls = '') => `<span class="wc-spot${cls}" style="left:${x(y)}%">${photo ? pic(photo) : '<i></i>'}${name ? `<b>${name}</b>` : ''}</span>`;
      const on = 2022.27;
      const lanes = [
        ['home', 'Home', '#e8892d', bar(2014.2, 2018.3, 'First apartment') + bar(2018.35, 2021.65, 'Flat in Alfama') + bar(2021.7, 2026.4, 'Our blue-door place')],
        ['school', 'School', '#7b62e0', bar(2013.6, 2015.9, 'Journalism') + bar(2018.7, 2021, 'Portuguese')],
        ['work', 'Work', '#2aa9c4', bar(2013.8, 2018.3, 'Pulse Magazine') + bar(2018.35, 2023.9, 'Tagus Studio') + bar(2024, 2026.4, 'My studio')],
        ['family', 'Family', '#d8487a', spot(2015.95, 'Christmas in Accra') + spot(on, '', 'grandmaparty', ' on')],
      ];
      const years = [2014, 2016, 2018, 2020, 2022, 2024, 2026];
      return `<div class="wc-tl">
          <div class="wc-axis"><span class="wc-names">Layers</span><div class="wc-plot">${years.map((y) => `<i style="left:${x(y)}%">${y}</i>`).join('')}</div></div>
          ${lanes.map(([g, name, color, html]) => `<div class="wc-lane" style="--c:${color}"><span class="wc-names">${stem(g, color)}${name}</span><div class="wc-plot">${html}</div></div>`).join('')}
          <div class="wc-under"><div class="wc-card">${pic('grandmaparty')}
            <div class="wc-card-in">
              <p class="wc-card-layer">${stem('family', '#ff8fb4')}Family</p>
              <h4>Grandma’s 80th</h4><p class="wc-card-when">9 Apr 2022</p>
              <p class="wc-card-tags"><span>Grandma Adaeze</span><span>Mum</span><span>Uncle Femi</span></p>
              <p class="wc-card-place">${stem('pin')}Lagos, Nigeria</p>
            </div></div><div class="wc-from-day"><i style="left:${x(on)}%"></i></div></div>
        </div>`;
    }

    function artPhotos() {
      const tile = (name, ratio, video = '') => `<span class="wc-tile" style="flex-grow:${ratio}">${pic(name)}${video ? `<em><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 4.6v10.8L15.4 10z"/></svg>${video}</em>` : ''}</span>`;
      const year = (y, age, tiles) => `<p class="wc-year"><b>${y}</b><span>· age ${age}</span></p><div class="wc-row">${tiles}</div>`;
      // Beside them the documents: a page (drawn, no real paper), its name and what it is; and one photo in two versions.
      const doc = (cls, name, what) => `<li><span class="wc-paper ${cls}"></span><span><b>${name}</b><small>${what}</small></span></li>`;
      return `<div class="wc-both"><div class="wc-wall">
          ${year(2025, '34–35', tile('capetown', 1.5) + tile('bookfair', 1.05) + tile('potterywheel', 1.2))}
          ${year(2019, '28–29', tile('lisbontram', 0.95) + tile('northernlights', 1.5, '0:24') + tile('lisbonbalcony', 1.05))}
        </div>
        <div class="wc-docs"><p class="wc-year"><b>Documents</b></p><ul>
          ${doc('', 'Rental contract', 'PDF · 12 pages')}
          ${doc('letter', 'Letter from Grandma', 'Scan')}
          ${doc('wide', 'Pottery certificate', 'PDF')}
        </ul>
          <p class="wc-year"><b>Duplicates</b></p><div class="wc-twice"><span>${pic('lemontree')}<small>720 × 720</small></span><span>${pic('lemontree')}<small>3024 × 3024</small><strong>Best</strong></span></div></div></div>`;
    }

    function artTitles() {
      const kinds = { movie: ['film', 'Movie'], series: ['tv', 'Series'], game: ['game', 'Game'], song: ['music', 'Song'] };
      const one = (kind, file, name, stars, by = '') => `<div class="wc-title k-${kind}"><span class="wc-cov">${pic(file)}${kind === 'song' ? '<i class="wc-disc"></i>' : ''}</span>
          <b>${name}</b><p>${stem(kinds[kind][0])}${kinds[kind][1]}${by ? ` · ${by}` : ''}</p><span class="lib-stars" style="--v:${stars * 20}%"></span></div>`;
      const year = (y, age, list) => `<p class="wc-year"><b>${y}</b><span>· age ${age}</span></p><div class="wc-titles">${list}</div>`;
      return `<div class="wc-wall">
          ${year(2025, '34–35', one('movie', 'sundays', 'Sundays in Belém', 5) + one('game', 'kites', 'Kingdom of Kites', 4) + one('series', 'station', 'Winter at Station Nine', 4) + one('song', 'tiles', 'Blue Tiles', 5, 'Rita Moura'))}
          ${year(2024, '33–34', one('series', 'flour', 'Flour & Midnight', 5) + one('song', 'ferry', 'Slow Ferry Home', 4, 'The Tin Lanterns') + one('movie', 'suitcase', 'A Suitcase for Two', 3) + one('game', 'courier', 'Starfall Courier', 5))}
        </div>`;
    }

    // Where the made-up life has been: [name, lon, lat, photos, where the callout sits]. The countries by their codes.
    const PLACES = [
      ['Lisbon', -9.1, 38.7, ['lisbontram', 'lisbonbalcony', 'lemontree'], 'left low'],
      ['Reykjavik', -21.9, 64.1, ['northernlights'], 'left'],
      ['Oaxaca', -96.7, 17.1, ['dayofthedead'], 'up'],
      ['Lagos', 3.4, 6.5, ['grandmaparty'], 'down'],
      ['Cape Town', 18.4, -33.9, ['capetown'], 'right'],
      ['London', -0.1, 51.5, [], 'right'],
      ['Tokyo', 139.7, 35.7, [], 'up'],
    ];
    const BEEN = { PT: 0.55, GB: 0.5, NG: 0.5, IS: 0.3, MX: 0.3, ZA: 0.3, JP: 0.3, GH: 0.24 };
    function artMap() {
      const spots = PLACES.map(([name, , , photos, side], i) => `<span class="wc-pin" data-pin="${i}"></span><div class="wc-call ${side}${photos.length ? '' : ' bare'}" data-pin="${i}">${photos.length ? `<span class="mc-photos n${photos.length}">${photos.map((p) => pic(p)).join('')}</span>` : ''}<b>${name}</b></div>`).join('');
      return `<div class="wc-map"><svg class="map-svg" aria-hidden="true"></svg>${spots}</div>`;
    }
    // The land is the app's own map; it may come after another feature was chosen (or the window closed).
    async function drawLand() {
      const turn = W.turn;
      const land = await host.loadLand().catch(() => null); // no server (the page opened from its file): the places alone
      const svg = W.open && turn === W.turn && $('.wc-map svg', el);
      if (!land || !svg) return;
      svg.innerHTML = `<g class="m-land">${land.countries.map((c) => `<path d="${c.d}"${BEEN[c.cc] ? ` class="been" style="fill-opacity:${BEEN[c.cc]}"` : ''}/>`).join('')}</g>`;
    }
    // From Mexico to Japan and from Iceland to Cape Town, whatever the shape of the stage.
    function placeMap(w, h) {
      const [l] = host.toMap(-122, 17);
      const [r] = host.toMap(158, 36);
      const [, t] = host.toMap(0, 78);
      const [, b] = host.toMap(0, -53);
      const s = Math.min(w / (r - l), (h - 60) / (b - t)); // room for the callouts at the top and bottom
      const x0 = (l + r) / 2 - w / s / 2;
      const y0 = (t + b) / 2 - h / s / 2;
      $('.wc-map svg', el).setAttribute('viewBox', `${x0} ${y0} ${w / s} ${h / s}`);
      for (const n of $$('.wc-map [data-pin]', el)) {
        const [, lon, lat] = PLACES[n.dataset.pin];
        const [x, y] = host.toMap(lon, lat);
        n.style.left = `${((x - x0) * s).toFixed(1)}px`;
        n.style.top = `${((y - y0) * s).toFixed(1)}px`;
      }
    }

    function artSocial() {
      const from = 2012;
      const x = (y) => 16 + ((y - from) / 14.6 + 0.0055) * 82; // % of the picture's width (the layers' names take the first 16), at the middle of a column
      const posts = [
        { kind: 'facebook', time: '2015-10-04', at: 2015.75, day: '4 Oct 2015', say: 'First 10k done! 58 minutes, one blister, and I would do it again tomorrow.', layer: '#5468c4' },
        { kind: 'instagram', time: '2019-07-14', at: 2019.5, day: '14 Jul 2019', say: 'I stood up for three whole seconds.', photo: 'surfericeira', layer: '#b5386e' },
        { kind: 'x', time: '2025-06-02', at: 2025.25, day: '2 Jun 2025', say: 'Reading at the Lisbon book fair at six. Come and say hello.', photo: 'bookfair', layer: '#4a5a6e' },
      ];
      // Years of posts: a column a season, higher where there were more (made up, the same every time).
      const cols = (i, a, b) => {
        let out = '';
        for (let y = a, k = i * 7; y < b; y += 0.25, k++) out += `<i style="left:${(((y - from) / 14.6) * 100).toFixed(2)}%;height:${22 + ((k * 37 + i * 13) % 11) * 6}%"></i>`;
        return out;
      };
      const spans = [[2012, 2020], [2015.5, 2026.4], [2017, 2026.4]];
      return `<div class="wc-soc">
          <div class="wc-posts">${posts.map((p) => `<div class="wc-post" style="--c:${p.layer}"><p class="wc-from">${platform(p.kind, p.time).icon}<b>${platform(p.kind, p.time).name}</b><span>${p.day}</span></p>${p.photo ? pic(p.photo) : ''}<p class="wc-say${p.photo ? '' : ' big'}">${p.say}</p></div>`).join('')}</div>
          <svg class="wc-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${posts.map((p, i) => `<path style="--c:${p.layer}" vector-effect="non-scaling-stroke" d="M${[17.5, 50, 82.5][i]} 0V22L${x(p.at).toFixed(2)} 42V100"/>`).join('')}</svg>
          <div class="wc-lanes">
            <div class="wc-drops">${posts.map((p, i) => `<i style="--c:${p.layer};left:${(((p.at - from) / 14.6 + 0.0055) * 100).toFixed(2)}%;height:calc(38px + (100% - 38px) / 3 * ${i})"></i>`).join('')}</div>
            <div class="wc-axis"><span class="wc-names"></span><div class="wc-plot">${[2012, 2014, 2016, 2018, 2020, 2022, 2024, 2026].map((y) => `<i style="left:${(((y - from) / 14.6) * 100).toFixed(2)}%">${y}</i>`).join('')}</div></div>
            ${posts.map((p, i) => `<div class="wc-lane" style="--c:${p.layer}"><span class="wc-names">${platform(p.kind, p.time).icon}${platform(p.kind, p.time).name}</span><div class="wc-plot"><div class="wc-cols">${cols(i, ...spans[i])}</div><span class="wc-day" style="left:${(((p.at - from) / 14.6) * 100).toFixed(2)}%"></span></div></div>`).join('')}
          </div>
        </div>`;
    }

    function artBack() {
      // The weeks of a life by chapter, as in Your life in numbers (fewer, larger squares here).
      const chapters = [[7.4, '#e8892d'], [18.4, '#43a85a'], [23.5, '#7b62e0'], [28.1, '#2aa9c4'], [34.8, '#e05577'], [36.8, '#2fae84']];
      const by = new Map();
      for (let c = 0; c < 56; c++) for (let r = 0; r < 17; r++) {
        const hit = chapters.find(([to]) => c + r / 17 < to);
        const k = hit ? hit[1] : '';
        by.set(k, `${by.get(k) || ''}M${c * 8 + 1} ${r * 8 + 1}h6v6h-6z`);
      }
      const weeks = `<svg viewBox="0 0 448 136" preserveAspectRatio="xMinYMin" aria-hidden="true">${[...by].map(([c, d]) => `<path d="${d}"${c ? ` fill="${c}"` : ' class="none"'}/>`).join('')}</svg>`;
      const day = (y, title, sub, photo) => `<li>${photo ? pic(photo) : `<span class="wc-nopic">${stem('star', '#e2a614')}</span>`}<span><b>${title}</b><small>${y} · ${sub}</small></span></li>`;
      return `<div class="wc-ways">
          <figure class="wc-play">${pic('marrakeshlane', 'wc-blur')}<h4>Slideshow</h4>${pic('marrakeshlane', 'wc-slide')}
            <figcaption><b>Getting lost in Marrakesh</b><span>10 Feb 2017 · age 26</span></figcaption>
          </figure>
          <div class="wc-panel days"><h4>On this day <span>14 March</span></h4><ul>${day(2020, 'Surprise 30th in Sintra', 'with Diogo and Chidinma', 'sintrapicnic')}${day(1990, 'I was born', 'Lagos, Nigeria')}</ul></div>
          <div class="wc-panel"><h4>Your life in numbers</h4><p class="wc-nums"><span><b>13,431</b>days lived</span><span><b>75</b>memories</span><span><b>10</b>people</span></p>${weeks}</div>
        </div>`;
    }

    // ─── drawing ───
    const lead = () => {
      const a = W.after;
      if (!a) return '';
      return `Your ${a.first ? 'first ' : ''}memory is ${a.unplaced ? 'waiting in Unplaced' : 'on your timeline'}. Here is what else you can do.`;
    };
    function build() {
      el.innerHTML = `<div class="wc-box"><header class="wc-head"><div><h2 id="wcTitle">What can I do?</h2><p class="wc-lead" hidden></p></div>
          <button type="button" class="btn wc-close" data-wc-close title="Close (Esc)">Go to my timeline</button></header>
        <div class="wc-main">
          <div class="wc-side"><div class="wc-list" role="tablist" aria-orientation="vertical" aria-labelledby="wcTitle">
            ${FEATURES.map((f, i) => `<button type="button" role="tab" class="wc-tab" id="wcTab${i}" aria-controls="wcShow" data-wc="${i}" style="--c:${f.color}">${stem(f.mark)}<span class="wc-name">${f.title}</span></button>`).join('')}
            </div>
            <div class="wc-links"><button type="button" class="link-btn" data-wc-go="tour">Show me how to add a memory</button><button type="button" class="link-btn" data-wc-go="tips">Tips &amp; shortcuts</button></div>
          </div>
          <section class="wc-show" id="wcShow" role="tabpanel">
            <p class="wc-text"></p>
            <p class="wc-note">Pictures show an example life</p>
            <div class="wc-stage" aria-hidden="true"><div class="wc-art"></div></div>
            <div class="wc-acts"></div>
          </section>
        </div></div>`;
      const p = $('.wc-lead', el);
      p.textContent = lead();
      p.hidden = !p.textContent;
      sizes.observe($('.wc-stage', el));
    }
    function show(i, { focus = false } = {}) {
      W.at = (i + FEATURES.length) % FEATURES.length;
      W.turn++;
      const f = FEATURES[W.at];
      $$('.wc-tab', el).forEach((t, k) => {
        const on = k === W.at;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
      });
      $('#wcShow', el).setAttribute('aria-labelledby', `wcTab${W.at}`);
      $('.wc-art', el).innerHTML = f.art();
      $('.wc-art', el).dataset.art = f.id;
      $('.wc-text', el).textContent = f.text;
      $('.wc-acts', el).innerHTML = f.acts.filter(([act]) => act !== 'dupes' || host.canDupes()).map(([act, label], k) => `<button type="button" class="btn${k ? '' : ' primary'}" data-wc-go="${act}">${esc(label)}</button>`).join('');
      fitArt();
      if (f.id === 'map') drawLand();
      const tab = $(`#wcTab${W.at}`, el);
      if (focus) tab.focus({ preventScroll: true });
      tab.scrollIntoView({ block: 'nearest' });
    }
    // The picture keeps its proportions and fills the stage: at least 1000 × 560 of its own pixels, more on the long side.
    function fitArt() {
      const stage = $('.wc-stage', el);
      const art = $('.wc-art', el);
      if (!stage || !stage.clientWidth || !stage.clientHeight) return;
      const s = Math.min(stage.clientWidth / 1000, stage.clientHeight / 560);
      const w = stage.clientWidth / s;
      const h = stage.clientHeight / s;
      Object.assign(art.style, { width: `${w}px`, height: `${h}px`, transform: `scale(${s})` });
      art.style.setProperty('--h', `${h}px`);
      if (art.dataset.art === 'map') placeMap(w, h);
    }
    const sizes = new ResizeObserver(() => W.open && fitArt());

    // ─── opening and closing ───
    // after: the tour just ended here: { first, unplaced } about its memory. Its feature is the one just tried, so the
    // window starts on the next.
    function open({ after = null, at = W.open ? W.at : after ? 1 : 0 } = {}) {
      if (host.tour()) return;
      host.closeOthers();
      if (!W.open) {
        const a = document.activeElement;
        W.opener = a && a !== document.body ? a : null;
        W.after = after;
        W.open = true;
        el.hidden = false;
        host.cover(true);
        build();
        for (const n of new Set(FEATURES.flatMap((f) => f.art().match(/example\/[a-z]+\.webp/g) || []))) new Image().src = n; // no blank while you look through
      }
      W.back = '';
      show(at, { focus: true });
    }
    function close({ restoreFocus = true } = {}) {
      W.back = '';
      if (!W.open) return;
      const had = el.contains(document.activeElement) || document.activeElement === document.body;
      W.open = false;
      W.turn++;
      W.after = null;
      sizes.disconnect();
      el.hidden = true;
      el.innerHTML = '';
      host.cover(false);
      host.uncovered();
      if (restoreFocus && had) (W.opener && W.opener.isConnected && W.opener.offsetParent !== null ? W.opener : $('#menuBtn')).focus({ preventScroll: true });
      W.opener = null;
    }
    // A window opened from here and closed again by the user leads back here, to the same feature.
    function comeBack(from) {
      if (W.back !== from) return false;
      open({ at: W.at });
      return true;
    }
    // Dialogs, Play and the imports open over the window. What takes its place leads back to it; a new memory, the tour
    // and the days beside the timeline need the timeline.
    function go(act) {
      if (act === 'memory' || act === 'tour') close({ restoreFocus: false });
      const { turn } = W;
      host.go[act](() => W.open && W.turn === turn); // still here, on the same feature
      if (!W.open && (act === 'titles' || act === 'map' || act === 'otd' || act === 'dupes')) W.back = act;
    }

    el.addEventListener('pointerdown', (e) => e.target === el && close()); // beside it, as with the dialogs
    el.addEventListener('click', (e) => {
      const on = (sel) => e.target.closest(sel);
      if (on('[data-wc-close]')) return close();
      const g = on('[data-wc-go]');
      if (g) return go(g.dataset.wcGo);
      const t = on('[data-wc]');
      if (t) show(Number(t.dataset.wc), { focus: true });
    });
    // A key pressed while the window is open and nothing is being typed. True: it was the window's. The arrows choose
    // from anywhere in the window, Home and End only from the list.
    function key(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
      if (e.target !== document.body && !el.contains(e.target)) return false;
      if (/^(Home|End)$/.test(e.key) && e.target !== document.body && !e.target.closest('.wc-list')) return false;
      const to = { ArrowDown: W.at + 1, ArrowRight: W.at + 1, ArrowUp: W.at - 1, ArrowLeft: W.at - 1, Home: 0, End: FEATURES.length - 1 }[e.key];
      if (to == null) return false;
      e.preventDefault();
      show(to, { focus: true });
      return true;
    }

    const state = () => ({ open: W.open, at: FEATURES[W.at].id, back: W.back });
    Object.assign(window.LLWhatCan, { isOpen: () => W.open, state, features: () => FEATURES.map((f) => ({ id: f.id, title: f.title, text: f.text, acts: f.acts })) }); // the checks read these
    return {
      open, close, key, comeBack,
      isOpen: () => W.open,
      // An import that opened over the window has closed: the keyboard goes back to its button.
      focus: () => W.open && ($('.wc-acts button', el) || el).focus({ preventScroll: true }),
    };
  }

  window.LLWhatCan = { init, isOpen: () => false };
})();
