/*
 * Where the app gets its songs: the list shipped with the app, lists downloaded from
 * the Music IDs API (kept in localStorage), or a live lookup for each scanned card.
 *
 * This file is the same in Hitster Companion and Scan & Devine: change both together.
 *
 *   const src = SongSources.create({ service: 'hitster', prefix: 'hitster', onChange });
 *   src.mode            'included' | 'saved' | 'live'
 *   src.savedCards()    cards of every downloaded list
 *   src.lookup(value)   card, or null when the API does not know it; throws when offline
 *   src.openUrl(value, 'deezer')  address that opens the card's song on a service
 *   src.proposeUrl(value)  address of the form to propose an unknown card
 *   src.mount(element)  draws the settings
 *
 * A card is { code, title, artist, year, ids: { youtube, spotify, ... } }.
 */
(function (root) {
  'use strict';

  const SITE = 'https://music.laendrun.ch';
  const API = SITE + '/api';
  const TIMEOUT = 8000;
  const MODES = [
    ['included', 'Liste incluse', 'Fournie avec l’application, fonctionne hors ligne.'],
    ['saved', 'Listes téléchargées', 'Gardées sur cet appareil, en plus de la liste incluse.'],
    ['live', 'Recherche en direct', 'Interroge music.laendrun.ch à chaque scan. Sans connexion, les listes de l’appareil prennent le relais.'],
  ];

  async function get(path) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT);
    try {
      const r = await fetch(API + path, { signal: ctl.signal });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally {
      clearTimeout(timer);
    }
  }

  const listPath = (id) => '/lists/' + id.split('/').map(encodeURIComponent).join('/');
  // Hitster box lists were once "hitster/fr/aaaa0010" and are now "hitster/aaaa0010": treat both as one list.
  const listKey = (id) => id.replace(/^hitster\/[^/]+\/(?=[a-z]{4}\d{4}$)/, 'hitster/');
  const sameList = (a, b) => listKey(a.id) === listKey(b.id);
  const isCard = (c) => !!c && typeof c.code === 'string' && !!c.ids && typeof c.ids === 'object';
  const plural = (n) => n + (n > 1 ? ' titres' : ' titre');

  function create({ service, prefix, onChange }) {
    const MODE_KEY = prefix + '.source.v1';
    const LISTS_KEY = prefix + '.lists.v1';
    let mode = 'included';
    let lists = []; // downloaded lists, as the API returned them
    let index = null; // lists the API offers
    let status = '';
    let busy = false;
    let box = null;

    try {
      const m = localStorage.getItem(MODE_KEY);
      if (MODES.some(([k]) => k === m)) mode = m;
    } catch (e) { }
    try {
      const saved = JSON.parse(localStorage.getItem(LISTS_KEY) || '[]');
      lists = saved.filter((l) => l && typeof l.id === 'string' && Array.isArray(l.cards));
    } catch (e) { }

    // Keeps the previous lists when the browser refuses to store the new ones.
    function store(next) {
      try {
        localStorage.setItem(LISTS_KEY, JSON.stringify(next));
      } catch (e) {
        return false;
      }
      lists = next;
      onChange();
      return true;
    }

    // One request at a time; the outcome is shown under the buttons.
    async function run(label, job) {
      if (busy) return;
      busy = true;
      status = label;
      draw();
      try {
        status = await job();
      } catch (e) {
        status = 'music.laendrun.ch est injoignable. Réessaie plus tard.';
      }
      busy = false;
      draw();
    }

    const loadIndex = () =>
      run('Chargement…', async () => {
        const data = await get('/lists');
        index = ((data && data.lists) || [])
          .filter((l) => l.service === service)
          .sort((a, b) => b.count - a.count);
        return index.length ? '' : 'Aucune liste disponible pour le moment.';
      });

    const download = (id) =>
      run('Téléchargement…', async () => {
        const old = lists.find((l) => l.id === id);
        const query = old ? '?revision=' + encodeURIComponent(old.revision) : '';
        const data = await get(listPath(id) + query);
        if (!data) return 'Cette liste n’existe plus sur music.laendrun.ch.';
        if (data.unchanged) return 'Cette liste est déjà à jour.';
        const { name, revision } = data;
        const cards = (data.cards || []).filter(isCard);
        const fresh = { id: data.id || id, name, revision, cards };
        const next = lists.filter((l) => !sameList(l, fresh)).concat(fresh);
        return store(next)
          ? name + ' : ' + plural(cards.length) + ' sur cet appareil.'
          : 'Pas assez de place sur cet appareil pour cette liste.';
      });

    function remove(id) {
      status = store(lists.filter((l) => l.id !== id)) ? 'Liste supprimée de cet appareil.' : 'Suppression impossible.';
      draw();
    }

    function setMode(m) {
      mode = m;
      try {
        localStorage.setItem(MODE_KEY, m);
      } catch (e) { }
      status = '';
      onChange();
      draw();
    }

    async function lookup(value) {
      const data = await get('/lookup?service=' + service + '&value=' + encodeURIComponent(value));
      return data && isCard(data.card) ? data.card : null;
    }

    // ---------- settings ----------
    function el(tag, className, text) {
      const n = document.createElement(tag);
      if (className) n.className = className;
      if (text) n.textContent = text;
      return n;
    }
    function button(text, onclick) {
      const b = el('button', 'src-btn', text);
      b.type = 'button';
      b.disabled = busy;
      b.onclick = onclick;
      return b;
    }
    function listRow(name, detail, buttons) {
      const row = el('div', 'src-list');
      const text = el('div', 'src-text');
      text.append(el('b', '', name), el('small', '', detail));
      row.append(text, ...buttons);
      return row;
    }

    function draw() {
      if (!box) return;
      box.textContent = '';
      const set = el('fieldset', 'src-modes');
      set.append(el('legend', '', 'Source des chansons'));
      for (const [key, name, detail] of MODES) {
        const label = el('label', 'src-mode');
        const radio = el('input');
        radio.type = 'radio';
        radio.name = prefix + '-source';
        radio.checked = key === mode;
        radio.onchange = () => {
          setMode(key);
          box.querySelector('input:checked').focus(); // draw() replaced the focused radio
        };
        const text = el('span', 'src-text');
        text.append(el('b', '', name), el('small', '', detail));
        label.append(radio, text);
        set.append(label);
      }
      box.append(set);

      if (mode === 'saved') {
        for (const l of lists)
          box.append(
            listRow(l.name, plural(l.cards.length) + ' sur cet appareil', [
              button('Mettre à jour', () => download(l.id)),
              button('Supprimer', () => remove(l.id)),
            ]),
          );
        if (index)
          for (const l of index.filter((i) => !lists.some((s) => sameList(s, i))))
            box.append(listRow(l.name, plural(l.count), [button('Télécharger', () => download(l.id))]));
        else box.append(button('Voir les listes disponibles', loadIndex));
      }
      const line = el('p', 'src-status', status);
      line.setAttribute('role', 'status');
      box.append(line);
    }

    return {
      get mode() { return mode; },
      savedCards: () => lists.flatMap((l) => l.cards),
      lookup,
      // Page to open in a tab: goes to the song on that service, or explains that the ID is missing.
      openUrl: (value, to) =>
        API + '/open?service=' + service + '&value=' + encodeURIComponent(value) + '&to=' + to,
      proposeUrl: (value) => SITE + '/#propose?service=' + service + '&value=' + encodeURIComponent(value),
      mount(element) { box = element; draw(); },
    };
  }

  root.SongSources = { create };
})(window);
