// Ruvee landing: reveals, encryption demo, server-view toggle, waitlist form. No dependencies.
(() => {
  'use strict';
  document.documentElement.classList.remove('no-js');

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const HEX = '0123456789abcdef';
  const rand = (set, n) => {
    let s = '';
    for (let i = 0; i < n; i++) s += set[(Math.random() * set.length) | 0];
    return s;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Scramble an element's text from its current value to `target`, character by character.
  function scramble(el, target, { duration = 700, set = B64 } = {}) {
    const from = el.textContent;
    const len = Math.max(from.length, target.length);
    if (reduced) {
      el.textContent = target;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const start = performance.now();
      const frame = (now) => {
        const p = Math.min(1, (now - start) / duration);
        let out = '';
        for (let i = 0; i < len; i++) {
          const settle = i / len;
          if (p >= settle + 0.25 || p === 1) out += target[i] ?? '';
          else if (p >= settle) out += set[(Math.random() * set.length) | 0];
          else out += from[i] ?? '';
        }
        el.textContent = out;
        if (p < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  /* ---------- Nav background on scroll ---------- */
  const nav = document.querySelector('[data-nav]');
  const onScroll = () => nav.classList.toggle('is-scrolled', window.scrollY > 12);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  /* ---------- Reveal on scroll, staggered within groups ---------- */
  document.querySelectorAll('.reveal-group').forEach((g) => {
    g.querySelectorAll(':scope > .reveal').forEach((el, i) => el.style.setProperty('--i', i));
  });
  document.querySelectorAll('.hero__copy > .reveal').forEach((el, i) => el.style.setProperty('--i', i));

  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      }
    },
    { rootMargin: '0px 0px -10% 0px', threshold: 0.12 },
  );
  // The hero plays on load; everything below it waits for the scroll.
  const heroReveals = document.querySelectorAll('.hero .reveal');
  setTimeout(() => heroReveals.forEach((el) => el.classList.add('is-in')), 60);
  document.querySelectorAll('.reveal, .road').forEach((el) => {
    if (!el.closest('.hero')) io.observe(el);
  });

  /* ---------- Hero encryption demo ---------- */
  const rows = [...document.querySelectorAll('[data-flow-row]')];
  const status = document.querySelector('[data-flow-status]');
  const packet = document.querySelector('[data-packet]');
  const log = document.querySelector('[data-log]');
  const MAX_LINES = 7;

  function addLog(html) {
    const line = document.createElement('span');
    line.className = 'l';
    line.innerHTML = html;
    log.appendChild(line);
    while (log.children.length > MAX_LINES) log.firstChild.remove();
  }
  const ts = () => new Date().toISOString().slice(11, 19);

  addLog(`<span class="k">ruvee-api</span> listening on :4000`);
  addLog(`${ts()} <span class="k">GET</span>  /health/ready <span class="ok">200</span>`);

  let heroVisible = true;
  new IntersectionObserver(([e]) => (heroVisible = e.isIntersecting)).observe(
    document.querySelector('.flow'),
  );

  async function flowLoop() {
    let i = 0;
    for (;;) {
      if (!heroVisible || document.hidden) {
        await sleep(600);
        continue;
      }
      const row = rows[i % rows.length];
      const code = row.querySelector('code');
      const plain = code.dataset.plain;
      const cipher = rand(B64, plain.length);

      row.classList.add('is-active');
      status.textContent = 'Encrypting on device…';
      await sleep(350);
      await scramble(code, cipher, { duration: 650 });
      status.textContent = 'Sealed. Sending ciphertext…';

      packet.classList.remove('is-go');
      void packet.offsetWidth;
      packet.classList.add('is-go');
      await sleep(820);

      const id = rand(HEX, 8);
      addLog(`${ts()} <span class="k">PUT</span>  /api/sync/${id} <span class="ok">201</span>`);
      await sleep(260);
      addLog(`  body: ${rand(B64, 26)}…`);
      await sleep(260);
      addLog(`  <span class="ok">stored</span> · readable: <span class="k">no</span>`);

      await sleep(500);
      status.textContent = 'Only your devices can decrypt it.';
      await scramble(code, plain, { duration: 600 });
      row.classList.remove('is-active');
      await sleep(900);
      i++;
    }
  }
  if (rows.length && log) {
    if (reduced) {
      addLog(`${ts()} <span class="k">PUT</span>  /api/sync/${rand(HEX, 8)} <span class="ok">201</span>`);
      addLog(`  body: ${rand(B64, 26)}…`);
      addLog(`  <span class="ok">stored</span> · readable: <span class="k">no</span>`);
      status.textContent = 'Only your devices can decrypt it.';
    } else {
      setTimeout(flowLoop, 900);
    }
  }

  /* ---------- Cipher strip in the zero-knowledge tile ---------- */
  const strip = document.querySelector('[data-cipher-strip]');
  if (strip) {
    strip.textContent = rand(B64, 120);
    if (!reduced) {
      setInterval(() => {
        if (document.hidden) return;
        strip.textContent = strip.textContent.slice(1) + rand(B64, 1);
      }, 90);
    }
  }

  /* ---------- "What the server sees" toggle ---------- */
  const sv = document.querySelector('.sv');
  const svSwitch = sv?.querySelector('.switch');
  const svCodes = sv ? [...sv.querySelectorAll('[data-sv-text]')] : [];
  const svCaption = sv?.querySelector('[data-sv-caption]');
  svCodes.forEach((c) => {
    c.dataset.plain = c.textContent;
    c.dataset.cipher = rand(B64, Math.max(16, c.textContent.length + 6));
  });
  let svBusy = false;
  async function setView(view) {
    if (svBusy || sv.classList.contains('is-server') === (view === 'server')) return;
    svBusy = true;
    const server = view === 'server';
    sv.classList.toggle('is-server', server);
    svSwitch.classList.toggle('is-server', server);
    sv.querySelectorAll('[data-view]').forEach((b) => {
      const on = b.dataset.view === view;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    svCaption.textContent = server
      ? 'Random-looking bytes. Without your keys there is nothing to read.'
      : 'Decrypted locally with keys only your devices hold.';
    await Promise.all(
      svCodes.map(async (c, i) => {
        await sleep(i * 55);
        return scramble(c, server ? c.dataset.cipher : c.dataset.plain, { duration: 600 });
      }),
    );
    svBusy = false;
  }
  sv?.querySelectorAll('[data-view]').forEach((b) =>
    b.addEventListener('click', () => setView(b.dataset.view)),
  );

  // Show it off once when the section first scrolls into view.
  if (sv && !reduced) {
    const once = new IntersectionObserver(
      async ([e]) => {
        if (!e.isIntersecting) return;
        once.disconnect();
        await sleep(900);
        await setView('server');
        await sleep(1800);
        await setView('you');
      },
      { threshold: 0.5 },
    );
    once.observe(sv.querySelector('.sv__panel'));
  }

  /* ---------- Cursor glow on feature tiles ---------- */
  document.querySelectorAll('[data-glow]').forEach((tile) => {
    tile.addEventListener('pointermove', (e) => {
      const r = tile.getBoundingClientRect();
      tile.style.setProperty('--mx', `${e.clientX - r.left}px`);
      tile.style.setProperty('--my', `${e.clientY - r.top}px`);
    });
  });

  /* ---------- Waitlist ---------- */
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  document.querySelectorAll('[data-waitlist]').forEach((form) => {
    const input = form.querySelector('input[type="email"]');
    const hp = form.querySelector('.hp');
    const btn = form.querySelector('button');
    const msg = form.querySelector('.waitlist__msg');

    const fail = (text) => {
      form.classList.remove('is-error');
      void form.offsetWidth;
      form.classList.add('is-error');
      msg.classList.add('is-error');
      msg.textContent = text;
      input.focus();
    };

    input.addEventListener('input', () => {
      form.classList.remove('is-error');
      msg.classList.remove('is-error');
      msg.textContent = '';
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = input.value.trim();
      if (!EMAIL.test(email) || email.length > 254) return fail('That email address looks off.');

      btn.classList.add('is-loading');
      btn.disabled = true;
      try {
        const res = await fetch('/api/waitlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, company: hp.value }),
        });
        if (res.status === 429) throw new Error('Too many tries. Give it a minute.');
        if (!res.ok) throw new Error('Something went wrong on our side. Please try again.');
        form.classList.add('is-done');
        msg.textContent = '';
        const done = document.createElement('div');
        done.className = 'done';
        done.innerHTML =
          '<svg viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="15"/><path d="M11 17.5l4 4 8-8"/></svg>' +
          '<div><b>You’re on the list.</b><span></span></div>';
        done.querySelector('span').textContent = `We’ll write to ${email} when early access opens.`;
        form.prepend(done);
      } catch (err) {
        fail(err instanceof TypeError ? 'Network error. Check your connection.' : err.message);
      } finally {
        btn.classList.remove('is-loading');
        btn.disabled = false;
      }
    });
  });
})();
