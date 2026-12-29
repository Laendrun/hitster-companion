document.addEventListener('DOMContentLoaded', function () {
  const startCameraBtn = document.getElementById('start-camera-btn');
  const scannerContainer = document.getElementById('scanner-container');
  const video = document.createElement('video');
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  scannerContainer.appendChild(video);

  // Services to listen on, with the address of a song when its ID is known
  const PLATFORMS = [
    ['spotify', 'Spotify', id => 'https://open.spotify.com/track/' + id],
    ['youtube', 'YouTube Music', id => 'https://music.youtube.com/watch?v=' + id],
    ['deezer', 'Deezer', id => 'https://www.deezer.com/track/' + id],
    ['apple', 'Apple Music', id => 'https://music.apple.com/song/' + id],
    ['tidal', 'Tidal', id => 'https://tidal.com/track/' + id],
    ['amazon', 'Amazon Music', id => 'https://music.amazon.com/tracks/' + id],
    ['qobuz', 'Qobuz', id => 'https://open.qobuz.com/track/' + id],
  ];

  let stream;
  let included = new Map(); // card code -> song, from assets/songs.json
  const source = SongSources.create({ service: 'hitster', prefix: 'hitster', onChange: () => setStatus('') });
  source.mount(document.getElementById('song-source'));

  startCameraBtn.addEventListener('click', function () {
    startCameraBtn.classList.add('hidden');
    scannerContainer.classList.remove('hidden');
    document.getElementById('result').classList.add('hidden');
    setStatus('');
    startScanner();
  });

  function startScanner() {
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      .then(newStream => {
        stream = newStream;
        video.srcObject = stream;
        video.play();
        requestAnimationFrame(scanQR);
      })
      .catch(err => console.error('Error accessing camera:', err));
  }

  function stopScanner() {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
      stream = null;
      scannerContainer.classList.add('hidden');
      startCameraBtn.classList.remove('hidden');
    }
  }

  function scanQR() {
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height);

      if (code) {
        const card = cardCode(code.data);
        if (card) {
          handleCard(card);
          return;
        }
      }
    }
    requestAnimationFrame(scanQR);
  }

  // "fr/aaaa0010/00123", or "fr/00123" for the first cards, whose link has no SKU
  function cardCode(url) {
    const m = /hitstergame\.com\/([a-z]{2,10}(?:-[a-z]{2,4})?)\/(?:([a-z]{4}\d{4})\/)?(\d{1,5})\/?(?:[?#]|$)/i.exec(url);
    return m ? [m[1], m[2], m[3].padStart(5, '0')].filter(Boolean).join('/').toLowerCase() : null;
  }

  // Box codes are unique worldwide, so the language only counts for cards without one:
  // "be/aaaa0082/00187" -> "aaaa0082/00187", but "fr/00002" stays as it is.
  function matchKey(code) {
    return code.split('/').slice(-2).join('/');
  }

  function indexIncluded(dataset) {
    const songs = new Map();
    for (const [language, { gamesets }] of Object.entries(dataset)) {
      for (const [sku, { cards }] of Object.entries(gamesets)) {
        for (const card of cards) {
          const code = [language, sku === 'none' ? '' : sku, card.CardNumber].filter(Boolean).join('/');
          songs.set(matchKey(code), { title: card.name, artist: card.artist, ids: { spotify: card.spotify_id, youtube: card.ytm_id } });
        }
      }
    }
    return songs;
  }

  function findOnDevice(code) {
    const key = matchKey(code);
    const saved = source.mode === 'included' ? null : source.savedCards().find(card => matchKey(card.code) === key);
    return saved || included.get(key) || null;
  }

  async function findSong(code) {
    if (source.mode !== 'live') return { song: findOnDevice(code) };
    try {
      return { song: await source.lookup(code) || findOnDevice(code) };
    } catch (err) {
      return { song: findOnDevice(code), offline: true };
    }
  }

  async function handleCard(code) {
    if (source.mode === 'live') setStatus('Recherche en cours…');
    const { song, offline } = await findSong(code);
    if (!stream) return; // the camera was stopped meanwhile
    if (song) {
      stopScanner();
      displaySong(song, code);
      return;
    }
    stopScanner();
    if (offline) {
      setStatus('Carte ' + code + ' introuvable sur cet appareil, et music.laendrun.ch est injoignable.');
      return;
    }
    setStatus('Carte ' + code + ' introuvable. Essaie une autre source ci-dessous, ou propose la chanson.');
    const link = platformLink('Proposer cette chanson', source.proposeUrl(code));
    link.id = 'propose-link';
    document.getElementById('scan-status').after(link);
  }

  function setStatus(text) {
    document.getElementById('scan-status').textContent = text;
    document.getElementById('propose-link')?.remove();
  }

  function displaySong(song, code) {
    document.getElementById('song-title').textContent = song.title;
    document.getElementById('song-artist').textContent = song.artist;
    document.getElementById('result').classList.remove('hidden');

    // A known ID opens the service directly, without needing music.laendrun.ch.
    // For the others, music.laendrun.ch finds the ID or shows what is missing.
    const known = document.getElementById('platform-buttons');
    const others = document.getElementById('other-buttons');
    known.textContent = '';
    others.textContent = '';
    for (const [key, name, songUrl] of PLATFORMS) {
      const id = song.ids[key];
      if (id) known.append(platformLink('Ouvrir sur ' + name, songUrl(encodeURIComponent(id))));
      else others.append(platformLink(name, source.openUrl(code, key)));
    }
    const more = document.getElementById('other-platforms');
    more.open = !known.children.length;
    more.classList.toggle('hidden', !others.children.length);
  }

  function platformLink(text, href) {
    const link = document.createElement('a');
    link.textContent = text;
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener';
    return link;
  }

  // Load your dataset
  fetch('assets/songs.json')
    .then(response => response.json())
    .then(data => {
      included = indexIncluded(data);
    });
});
