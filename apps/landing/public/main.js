// Ruvee landing: hero entrance, encryption demo, server-view toggle, waitlist form. No dependencies.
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
  function scramble(el, target, { duration = 600, set = B64 } = {}) {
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

  /* ---------- Nav: solid paper once the page scrolls ---------- */
  const nav = document.querySelector('[data-nav]');
  const onScroll = () => nav.classList.toggle('is-scrolled', window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  // The small-screen menu closes when a link is chosen.
  const menu = document.querySelector('[data-menu]');
  menu
    ?.querySelectorAll('a')
    .forEach((a) => a.addEventListener('click', () => (menu.open = false)));

  /* ---------- The one entrance: the hero fades in on load ---------- */
  const heroReveals = document.querySelectorAll('.hero .reveal');
  heroReveals.forEach((el, i) => el.style.setProperty('--i', i));
  setTimeout(() => heroReveals.forEach((el) => el.classList.add('is-in')), 30);

  /* ---------- Hero encryption demo: each item leaves as ciphertext, once ---------- */
  const rows = [...document.querySelectorAll('[data-flow-row]')];
  const status = document.querySelector('[data-flow-status]');
  const packet = document.querySelector('[data-packet]');
  const log = document.querySelector('[data-log]');
  const replay = document.querySelector('[data-flow-replay]');
  const MAX_LINES = 8;

  function addLog(html) {
    const line = document.createElement('span');
    line.className = 'l';
    line.innerHTML = html;
    log.appendChild(line);
    while (log.children.length > MAX_LINES) log.firstChild.remove();
  }
  const ts = () => new Date().toISOString().slice(11, 19);
  const logStored = () => {
    addLog(
      `${ts()} <span class="k">PUT</span>  /api/sync/${rand(HEX, 8)} <span class="ok">201</span>`,
    );
    addLog(`  body: ${rand(B64, 26)}…`);
    addLog(`  stored · readable: <span class="no">no</span>`);
  };

  let heroVisible = true;
  const flowEl = document.querySelector('.flow');
  if (flowEl) {
    new IntersectionObserver(([e]) => (heroVisible = e.isIntersecting)).observe(flowEl);
  }
  const waitVisible = async () => {
    while (!heroVisible || document.hidden) await sleep(400);
  };

  async function playFlow() {
    replay.hidden = true;
    for (const row of rows) {
      await waitVisible();
      const code = row.querySelector('code');
      const plain = code.dataset.plain;
      const cipher = rand(B64, plain.length);

      row.classList.add('is-active');
      status.textContent = 'Encrypting on your device';
      await sleep(300);
      await scramble(code, cipher);
      status.textContent = 'Sending ciphertext to your server';

      packet.textContent = cipher.slice(0, 8);
      packet.classList.remove('is-go');
      void packet.offsetWidth;
      packet.classList.add('is-go');
      await sleep(760);

      logStored();
      await sleep(600);
      status.textContent = 'Only your devices can decrypt it';
      await scramble(code, plain, { duration: 500 });
      row.classList.remove('is-active');
      await sleep(500);
    }
    replay.hidden = false;
  }

  if (rows.length && log) {
    addLog(`<span class="k">ruvee-api</span> listening on :4000`);
    addLog(`${ts()} <span class="k">GET</span>  /health/ready <span class="ok">200</span>`);
    if (reduced) {
      logStored();
      status.textContent = 'Only your devices can decrypt it';
    } else {
      setTimeout(playFlow, 900);
      replay.addEventListener('click', playFlow);
    }
  }

  /* ---------- Ciphertext band in the zero-knowledge feature ---------- */
  const strip = document.querySelector('[data-cipher-strip]');
  if (strip) strip.textContent = rand(B64, 160);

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
      : 'Decrypted locally with keys only your devices hold';
    await Promise.all(
      svCodes.map(async (c, i) => {
        await sleep(i * 50);
        return scramble(c, server ? c.dataset.cipher : c.dataset.plain, { duration: 500 });
      }),
    );
    svBusy = false;
  }
  sv?.querySelectorAll('[data-view]').forEach((b) =>
    b.addEventListener('click', () => setView(b.dataset.view)),
  );

  // Show the switch once when the section first scrolls into view.
  if (sv && !reduced) {
    const once = new IntersectionObserver(
      async ([e]) => {
        if (!e.isIntersecting) return;
        once.disconnect();
        await sleep(800);
        await setView('server');
        await sleep(1800);
        await setView('you');
      },
      { threshold: 0.5 },
    );
    once.observe(sv.querySelector('.sv__panel'));
  }

  /* ---------- Waitlist ---------- */
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  document.querySelectorAll('[data-waitlist]').forEach((form) => {
    const input = form.querySelector('input[type="email"]');
    const hp = form.querySelector('.hp');
    const btn = form.querySelector('button');
    const msg = form.querySelector('.waitlist__msg');

    const fail = (text) => {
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
          '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg>' +
          '<div><b>You’re on the list</b><span></span></div>';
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
