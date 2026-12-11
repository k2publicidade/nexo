/* NEXO — interações e motion */
(() => {
  // Preencha para ativar os canais de contato do formulário.
  const CONFIG = {
    whatsapp: '',   // ex.: '5521900000000' (DDI + DDD + número)
    email: '',      // ex.: 'contato@nexogestao.com.br'
    instagram: 'nexogestaodenegocios',
  };

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hasGsap = !!(window.gsap && window.ScrollTrigger);
  const motion = root.classList.contains('motion') && hasGsap;
  if (!motion) {
    root.classList.remove('motion');
    document.querySelector('[data-sweep]').setAttribute('width', 1100); // show the full ribbon
  }

  $$('[data-year]').forEach(el => (el.textContent = new Date().getFullYear()));

  /* ---------- Smooth scroll + anchors ---------- */
  let lenis = null;
  if (motion && window.Lenis) {
    lenis = new Lenis({ duration: 1.15, easing: t => 1 - Math.pow(1 - t, 4) });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add(t => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  }
  const goTo = target => {
    if (!target) return;
    if (lenis) lenis.scrollTo(target, { offset: target.id === 'top' ? 0 : -10, duration: 1.4 });
    else target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  };

  /* ---------- Menu ---------- */
  const menu = $('[data-menu]');
  const toggle = $('[data-menu-toggle]');
  const setMenu = open => {
    toggle.setAttribute('aria-expanded', open);
    toggle.querySelector('.sr-only').textContent = open ? 'Fechar menu' : 'Abrir menu';
    menu.hidden = !open;
    document.body.style.overflow = open ? 'hidden' : '';
    if (lenis) open ? lenis.stop() : lenis.start();
    if (open && motion) gsap.from($$('a', menu), { y: 40, opacity: 0, filter: 'blur(8px)', stagger: .06, duration: .8, ease: 'power3.out' });
  };
  toggle.addEventListener('click', () => setMenu(toggle.getAttribute('aria-expanded') !== 'true'));
  addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { setMenu(false); toggle.focus(); } });

  /* ---------- Pages: each menu item is its own page; <html data-page> shows one at a time ---------- */
  const pageOf = el => (el.closest('[data-view]') || $('#top')).dataset.view;
  const links = $$('.nav__links a, .menu nav a, .footer nav a');
  const markPage = page => links.forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + page));
  const showPage = (id, push) => {
    const target = $('#' + id) || $('#top');
    const page = pageOf(target);
    if (push && location.hash !== '#' + target.id) history.pushState(null, '', '#' + target.id);
    if (page === root.dataset.page) return goTo(target);
    root.dataset.page = page;
    markPage(page);
    if (motion) ScrollTrigger.refresh(); else buildThread();
    const top = target.id === page; // a page link opens the page at its top, a section link scrolls to the section
    if (lenis) lenis.scrollTo(top ? 0 : target, { immediate: true, force: true });
    else top ? scrollTo(0, 0) : target.scrollIntoView();
    if (motion) gsap.fromTo('main', { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: .8, ease: 'power3.out', clearProps: 'transform' });
    const heading = $('h1, h2, h3, h4', target) || target;
    if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
  };
  addEventListener('popstate', () => showPage(location.hash.slice(1) || 'top'));

  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = $(a.getAttribute('href'));
    if (!target) return;
    e.preventDefault();
    if (!menu.hidden) setMenu(false);
    const preset = a.dataset.preset;
    if (preset) { const r = $(`input[name="perfil"][value="${preset}"]`); if (r) r.checked = true; }
    showPage(target.id, true);
  });

  { // a link from another page can preselect the contact reason: /?perfil=Contratante%20de%20shows#contato
    const preset = new URLSearchParams(location.search).get('perfil');
    const r = preset && $$('input[name="perfil"]').find(i => i.value === preset);
    if (r) r.checked = true;
  }

  /* ---------- Accordion ---------- */
  const setItem = (li, open) => {
    const btn = $('button', li), body = $('.service__body', li);
    if ((btn.getAttribute('aria-expanded') === 'true') === open) return;
    btn.setAttribute('aria-expanded', open);
    if (!motion) { body.hidden = !open; return; }
    gsap.killTweensOf(body);
    if (open) {
      body.hidden = false;
      gsap.fromTo(body, { height: 0 }, { height: 'auto', duration: .7, ease: 'power3.inOut', onComplete: () => ScrollTrigger.refresh() });
      gsap.fromTo($('p', body), { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: .7, delay: .15, ease: 'power3.out' });
    } else {
      gsap.to(body, { height: 0, duration: .55, ease: 'power3.inOut', onComplete: () => { body.hidden = true; body.style.height = ''; ScrollTrigger.refresh(); } });
    }
  };
  $$('[data-accordion]').forEach(list => {
    const items = $$('.service', list); // each list opens one item at a time, independently
    items.forEach(li => $('button', li).addEventListener('click', () => {
      const willOpen = $('button', li).getAttribute('aria-expanded') !== 'true';
      items.forEach(o => o !== li && setItem(o, false));
      setItem(li, willOpen);
    }));
  });

  /* ---------- Form ---------- */
  const form = $('[data-form]');
  const status = $('[data-status]');
  const say = (msg, kind) => { status.textContent = msg; status.className = 'form__status' + (kind ? ' is-' + kind : ''); };
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = form.elements;
    const nome = f.nome.value.trim(), contato = f.contato.value.trim(), mensagem = f.mensagem.value.trim();
    const perfil = form.querySelector('input[name="perfil"]:checked').value;
    const contatoOk = /\S+@\S+\.\S+/.test(contato) || contato.replace(/\D/g, '').length >= 8;
    const errors = [
      [!nome, f.nome, 'Informe seu nome.'],
      [!contatoOk, f.contato, 'Informe um e-mail válido ou um WhatsApp com DDD.'],
      [!mensagem, f.mensagem, 'Escreva sua mensagem.'],
    ];
    errors.forEach(([bad, el]) => el.setAttribute('aria-invalid', bad));
    const first = errors.find(([bad]) => bad);
    if (first) { say(first[2], 'error'); first[1].focus(); return; }

    const text = `Olá, NEXO! Sou ${nome} (${perfil}).\n\n${mensagem}\n\nContato: ${contato}`;
    if (CONFIG.whatsapp) {
      open(`https://wa.me/${CONFIG.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
      say('Abrimos o WhatsApp com a sua mensagem pronta. É só enviar.', 'ok');
    } else if (CONFIG.email) {
      location.href = `mailto:${CONFIG.email}?subject=${encodeURIComponent('Contato pelo site: ' + perfil)}&body=${encodeURIComponent(text)}`;
      say('Abrimos o seu e-mail com a mensagem pronta. É só enviar.', 'ok');
    } else {
      let copied = false;
      try { await navigator.clipboard.writeText(text); copied = true; } catch (_) { /* clipboard blocked: user can still type */ }
      open(`https://ig.me/m/${CONFIG.instagram}`, '_blank', 'noopener');
      say(copied ? 'Mensagem copiada. Abrimos o direct do Instagram: cole e envie.' : 'Abrimos o direct do Instagram. Envie sua mensagem por lá.', 'ok');
    }
  });
  $$('input, textarea', form).forEach(el => el.addEventListener('input', () => el.removeAttribute('aria-invalid')));

  /* ---------- Nav state + current section ---------- */
  const nav = $('[data-nav]');
  let lastY = scrollY;
  const onScrollNav = () => {
    const y = scrollY;
    nav.classList.toggle('is-scrolled', y > 40);
    nav.classList.toggle('is-hidden', y > lastY && y > innerHeight * .8 && menu.hidden);
    lastY = y;
  };
  addEventListener('scroll', onScrollNav, { passive: true });
  markPage(root.dataset.page);

  /* ---------- Thread: the N's ribbon runs through the page ---------- */
  const flow = $('[data-flow]');
  const svg = $('[data-thread]');
  const line = $('[data-thread-line]'), ghost = $('[data-thread-ghost]'), head = $('[data-thread-head]');
  let samples = [], total = 0, flowTop = 0;
  const buildThread = () => {
    const w = flow.clientWidth, h = flow.scrollHeight;
    flowTop = flow.getBoundingClientRect().top + scrollY;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.style.height = h + 'px';
    const pts = [[w * .5, 0]];
    const fr = flow.getBoundingClientRect();
    $$('[data-thread-x]', flow).filter(sec => sec.offsetParent).forEach((sec, i) => { // only the current page's sections
      const narrow = w < 700; // phones: keep the line in the side gutters
      const x = w * (narrow ? (i % 2 ? .95 : .05) : parseFloat(sec.dataset.threadX));
      const top = sec.offsetTop, sh = sec.offsetHeight;
      const at = sec.dataset.threadAt && $(sec.dataset.threadAt, sec);
      if (at) { const r = at.getBoundingClientRect(); pts.push([r.left - fr.left + r.width / 2, r.top - fr.top + r.height / 2]); }
      else if (sec.hasAttribute('data-thread-end')) pts.push([x, top + Math.min(sh * .14, 160)]);
      else if (sec.hasAttribute('data-thread-skip')) pts.push([x, top + sh * .5]);
      else pts.push([x, top + sh * .55]);
    });
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], k = (y1 - y0) * .55;
      d += ` C${x0} ${y0 + k} ${x1} ${y1 - k} ${x1} ${y1}`;
    }
    line.setAttribute('d', d); ghost.setAttribute('d', d);
    total = line.getTotalLength();
    line.style.strokeDasharray = total;
    samples = [];
    const n = 800;
    for (let i = 0; i <= n; i++) { const l = total * i / n; samples.push([l, line.getPointAtLength(l)]); }
    drawThread();
  };
  const drawThread = () => {
    if (!samples.length) return;
    if (!motion) { line.style.strokeDashoffset = 0; head.style.opacity = 0; return; }
    const target = scrollY + innerHeight * .62 - flowTop;
    let lo = 0, hi = samples.length - 1; // path y is monotonic: binary search
    while (lo < hi) { const mid = (lo + hi) >> 1; samples[mid][1].y < target ? (lo = mid + 1) : (hi = mid); }
    const [len, p] = samples[lo];
    const drawn = target <= 0 ? 0 : len;
    line.style.strokeDashoffset = total - drawn;
    head.setAttribute('cx', p.x); head.setAttribute('cy', p.y);
    head.style.opacity = drawn > 2 ? 1 : 0;
  };
  addEventListener('scroll', drawThread, { passive: true });
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(buildThread, 150); });
  if (document.fonts) document.fonts.ready.then(buildThread);
  buildThread();

  /* ---------- A vida de uma música: 3D film, loaded on demand; falls back to a plain list ---------- */
  const vida = $('[data-vida]');
  const vidaOff = () => { root.classList.remove('vida-live'); motion ? ScrollTrigger.refresh() : buildThread(); };
  if (vida && root.classList.contains('vida-live')) {
    if (!motion) vidaOff();
    else {
      vida.addEventListener('vida:fail', vidaOff);
      // three.js (~700 KB) stays out of the first paint: it loads once the page is idle, or sooner if the reader heads for the film
      // The film lives on the Gestão Artística page: it downloads when idle and starts once that page shows it.
      let mod = null;
      const load = () => (mod = mod || import('./vida.js'));
      const near = new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) return;
        near.disconnect();
        load().then(m => m.start({ lenis })).catch(err => { console.warn('vida:', err); vidaOff(); });
      }, { rootMargin: '150% 0px' });
      near.observe(vida);
      const idle = () => (window.requestIdleCallback || setTimeout)(() => load().catch(() => {}), { timeout: 2500 });
      document.readyState === 'complete' ? idle() : addEventListener('load', idle, { once: true });
    }
  }

  if (!motion) return;

  /* ---------- GSAP motion ---------- */
  gsap.registerPlugin(ScrollTrigger);
  ScrollTrigger.addEventListener('refresh', buildThread);

  // Split headline + manifesto into words
  const splitWords = (el, cls) => {
    const words = el.textContent.trim().split(/\s+/);
    el.setAttribute('aria-label', el.textContent.trim());
    el.innerHTML = words.map(w => `<span class="${cls}" aria-hidden="true">${w}</span>`).join(' ');
    return $$('.' + cls, el);
  };
  const heroWords = splitWords($('[data-split]'), 'w');

  // Intro: the N assembles — left bar rises, ribbon sweeps, right bar drops
  const sweep = $('[data-sweep]');
  const intro = gsap.timeline({ defaults: { ease: 'power4.inOut' } });
  intro
    .fromTo('[data-glow]', { opacity: 0, scale: .7 }, { opacity: 1, scale: 1, duration: 3, ease: 'power2.out' }, 0)
    .fromTo('[data-mark]', { scale: .9 }, { scale: 1, duration: 3.2, ease: 'power3.out', transformOrigin: '50% 50%' }, 0)
    .to('[data-part="left"]', { clipPath: 'inset(0% 0 0 0)', duration: 1.1 }, .15)
    .to(sweep, { attr: { width: 1100 }, duration: 1.35, ease: 'power3.inOut' }, .5)
    .to('[data-part="right"]', { clipPath: 'inset(0 0 0% 0)', duration: 1.05 }, 1.05)
    .fromTo(heroWords, { opacity: 0, y: 28, filter: 'blur(14px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: 1.2, stagger: .08, ease: 'power3.out' }, 1.55)
    .fromTo('[data-hero-fade]', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 1, stagger: .12, ease: 'power3.out' }, 2.1)
    .fromTo(nav, { opacity: 0 }, { opacity: 1, duration: 1, ease: 'power2.out' }, 2.3);
  if (root.dataset.page !== 'top') intro.progress(1); // opened straight on another page: no hero intro to wait for

  // Light follows the pointer, the mark tilts away from it
  const stage = $('[data-stage]');
  if (matchMedia('(pointer: fine)').matches) {
    const rx = gsap.quickTo(stage, 'rotationX', { duration: 1.2, ease: 'power3' });
    const ry = gsap.quickTo(stage, 'rotationY', { duration: 1.2, ease: 'power3' });
    const gx = gsap.quickTo('[data-glow]', 'x', { duration: 2, ease: 'power3' });
    const gy = gsap.quickTo('[data-glow]', 'y', { duration: 2, ease: 'power3' });
    $('[data-hero]').addEventListener('pointermove', e => {
      const nx = e.clientX / innerWidth - .5, ny = e.clientY / innerHeight - .5;
      ry(nx * 14); rx(-ny * 10); gx(nx * 120); gy(ny * 80);
    });
  }

  // Hero hands off to the thread: mark pushes forward and dissolves into the line
  gsap.timeline({ scrollTrigger: { trigger: '[data-hero]', start: 'top top', end: 'bottom top', scrub: true } })
    .to('[data-mark]', { scale: 1.35, yPercent: 18, opacity: 0, ease: 'none' }, 0)
    .to('.hero__copy', { yPercent: -30, opacity: 0, ease: 'none' }, 0)
    .to('[data-glow]', { yPercent: 40, opacity: .2, ease: 'none' }, 0);

  // Mentra: rings open outward as the section arrives
  gsap.fromTo('.orb__ring', { scale: .35, opacity: 0 }, {
    scale: 1, opacity: 1, stagger: .12, ease: 'none',
    scrollTrigger: { trigger: '#mentra', start: 'top 85%', end: 'center 55%', scrub: true },
  });

  ScrollTrigger.refresh();
})();
