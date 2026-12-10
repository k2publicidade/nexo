/* Página de artista: monta mídia a partir do JSON #artista; seções sem material ficam ocultas. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, attrs = {}, kids = []) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) k === 'text' ? (n.textContent = v) : n.setAttribute(k, v);
    n.append(...kids);
    return n;
  };
  let raw = {};
  try { raw = JSON.parse($('#artista').textContent); } catch (e) { console.error('artista: JSON #artista inválido', e); }
  const data = { capa: 0, fotos: [], videos: [], musica: [], numeros: [], redes: {}, ...raw };
  // ?rascunho mostra molduras vazias para revisar o layout antes do material chegar; nunca aparece sem o parâmetro.
  if (new URLSearchParams(location.search).has('rascunho')) {
    const ph = (n, w, h) => Array.from({ length: n }, (_, i) => ({ src: '', alt: `Foto ${i + 1}`, w, h: i % 2 ? h : w * 1.25 }));
    if (!data.fotos.length) data.fotos = ph(7, 1200, 800);
    if (!data.videos.length) data.videos = [1, 2, 3].map(i => ({ titulo: `Vídeo ${i}` }));
    if (!data.musica.length) data.musica = [{ titulo: 'Player do Spotify' }];
    if (!data.numeros.length) data.numeros = ['Ouvintes mensais', 'Seguidores', 'Shows'].map(r => ({ valor: '—', rotulo: r }));
    document.body.classList.add('is-rascunho');
  }

  $$('[data-year]').forEach(n => (n.textContent = new Date().getFullYear()));

  /* Capa */
  const capa = data.fotos[data.capa ?? 0];
  if (capa && capa.src) {
    $('[data-cover]').replaceChildren(el('img', { src: capa.src, alt: '', width: capa.w, height: capa.h, fetchpriority: 'high', decoding: 'async' }));
    $('[data-hero]').classList.add('has-cover');
  }

  /* Título palavra por palavra: sobe de desfocado para nítido */
  const title = $('[data-nome]');
  title.setAttribute('aria-label', title.textContent);
  title.replaceChildren(...title.textContent.replace(' + ', ' + ').split(' ').map((w, i) => el('span', { class: 'w', style: `--i:${i}`, 'aria-hidden': 'true', text: w })));

  const fill = (key, render) => {
    const items = data[key] || [];
    const sec = $(`[data-sec="${key}"]`);
    if (!items.length || !sec) return;
    $('[data-list]', sec).append(...items.map(render));
    sec.hidden = false;
  };

  fill('numeros', n => el('li', { class: 'rv' }, [
    el('strong', { text: n.valor }), el('span', { text: n.rotulo }), ...(n.fonte ? [el('small', { text: n.fonte })] : []),
  ]));

  fill('musica', m => m.spotify
    ? el('iframe', {
      src: `https://open.spotify.com/embed/${m.spotify}?theme=0`, title: m.titulo || 'Player do Spotify', loading: 'lazy',
      height: /^track\//.test(m.spotify) ? 152 : 352, allow: 'encrypted-media; clipboard-write', class: 'rv',
    })
    : el('div', { class: 'a-ph a-ph--player rv', text: m.titulo }));

  fill('videos', v => {
    const box = el('figure', { class: 'a-video rv' });
    const cap = v.titulo ? [el('figcaption', { text: v.titulo })] : [];
    if (v.src) { // arquivo próprio
      box.append(el('video', { src: v.src, poster: v.poster, controls: '', preload: 'none', playsinline: '' }), ...cap);
    } else if (v.youtube) { // fachada leve: o player do YouTube só carrega no clique
      const play = el('button', { type: 'button', class: 'a-video__play', 'aria-label': `Assistir: ${v.titulo || 'vídeo'}` }, [
        el('img', { src: `https://i.ytimg.com/vi/${v.youtube}/hqdefault.jpg`, alt: '', loading: 'lazy' }), el('i', { 'aria-hidden': 'true' }),
      ]);
      play.addEventListener('click', () => {
        const player = el('iframe', {
          src: `https://www.youtube-nocookie.com/embed/${v.youtube}?autoplay=1&rel=0`, title: v.titulo || 'Vídeo',
          allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
        });
        play.replaceWith(player);
        player.focus(); // keyboard users keep their place
      }, { once: true });
      box.append(play, ...cap);
    } else box.append(el('div', { class: 'a-ph', text: v.titulo }));
    return box;
  });

  /* Galeria + ampliação */
  const box = $('[data-lightbox]');
  const fotos = data.fotos.filter(f => f.src);
  let at = 0;
  const show = i => {
    at = (i + fotos.length) % fotos.length;
    const f = fotos[at], img = $('img', box);
    img.src = f.src; img.alt = f.alt || '';
    $('figcaption', box).textContent = f.alt ? `${f.alt} · ${at + 1}/${fotos.length}` : `${at + 1}/${fotos.length}`;
  };
  fill('fotos', (f, i) => el('li', { class: 'rv' }, [f.src
    ? (() => {
      const b = el('button', { type: 'button', 'aria-label': `Ampliar: ${f.alt || `foto ${i + 1}`}` }, [
        el('img', { src: f.thumb || f.src, alt: f.alt || '', width: f.w, height: f.h, loading: 'lazy', decoding: 'async' }),
      ]);
      b.addEventListener('click', () => { show(fotos.indexOf(f)); box.showModal(); });
      return b;
    })()
    : el('div', { class: 'a-ph', style: `aspect-ratio:${f.w}/${f.h}`, text: f.alt })]));
  $$('[data-step]', box).forEach(b => b.addEventListener('click', () => show(at + +b.dataset.step)));
  $('[data-close]', box).addEventListener('click', () => box.close());
  box.addEventListener('click', e => { if (e.target === box) box.close(); }); // clique fora da foto
  box.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') show(at + 1);
    if (e.key === 'ArrowLeft') show(at - 1);
  });
  if (fotos.length < 2) $$('[data-step]', box).forEach(b => (b.hidden = true));

  /* Redes */
  const R = data.redes || {};
  const redes = [
    ['Instagram', R.instagram && `https://www.instagram.com/${R.instagram}/`],
    ['YouTube', R.youtube], ['Spotify', R.spotify],
    ['TikTok', R.tiktok && `https://www.tiktok.com/@${R.tiktok}`],
  ].filter(([, url]) => url);
  if (redes.length) {
    const ul = $('[data-redes]');
    ul.append(...redes.map(([nome, href]) => el('li', {}, [el('a', { href, target: '_blank', rel: 'noopener', text: nome })])));
    ul.hidden = false;
  }

  /* Entrada ao rolar */
  const rv = $$('.rv');
  if (!document.documentElement.classList.contains('motion') || !('IntersectionObserver' in window)) return rv.forEach(n => n.classList.add('in'));
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.style.setProperty('--d', `${(rv.indexOf(e.target) % 4) * 0.07}s`);
    e.target.classList.add('in');
    io.unobserve(e.target);
  }), { rootMargin: '0px 0px -8% 0px' });
  rv.forEach(n => io.observe(n));
})();
