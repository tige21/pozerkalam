(() => {
  const key = 'pz_entry_v1';
  const canonical = document.querySelector('meta[property="og:url"]')?.content;
  if (!canonical) return;
  const page = new URL(canonical).pathname;
  const game = page === '/play/';
  const query = new URLSearchParams(location.search);
  const campaign = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  const returning = game && (/^#auth=/.test(location.hash) || /[?&]InvId=\d+/i.test(location.search));
  const ref = document.referrer && new URL(document.referrer);
  const internal = ref && ref.origin === location.origin;
  const navigation = performance.getEntriesByType('navigation')[0]?.type;
  const repeat = navigation === 'reload' || navigation === 'back_forward';
  function stored() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key));
      if (saved && Date.now() - saved.time < 1800000 && typeof saved.page === 'string' && typeof saved.source === 'string'
          && campaign.every(k => saved.utm?.[k] === undefined || typeof saved.utm[k] === 'string')) return saved;
    } catch {}
  }
  let visit = internal || returning || repeat ? stored() : undefined;
  const first = !visit;
  if (first) {
    const host = ref && ref.hostname;
    const tagged = campaign.some(k => query.has(k)) || query.has('gclid') || query.has('yclid');
    const source = returning ? 'unknown' : tagged ? 'campaign'
      : /^(www\.)?google\.(com|ru|kz|by)$/.test(host) ? 'google'
      : /^(www\.)?(yandex\.(ru|com|kz|by)|ya\.ru)$/.test(host) ? 'yandex'
      : !ref ? 'direct' : internal ? 'unknown' : 'referral';
    visit = { page, source, utm: {} };
    for (const k of campaign) if (query.get(k)) visit.utm[k] = query.get(k).slice(0, 128);
  }
  function save() {
    visit.time = Date.now();
    try { sessionStorage.setItem(key, JSON.stringify(visit)); } catch {}
  }
  const props = { entry_page: visit.page, entry_source: visit.source };
  if (game) {
    window.pzEntry = {
      props,
      utm: visit.utm,
      firstOpen: !visit.opened && !returning,
      firstMove() {
        const latest = stored();
        if (visit.moved || (latest?.page === visit.page && latest.source === visit.source && latest.moved)) return false;
        visit.moved = true;
        save();
        return true;
      },
    };
    visit.opened = true;
  }
  save();
  if (game || !first || repeat || !['google', 'yandex'].includes(visit.source)) return;
  // Сам счётчик видит URL и referrer целиком. Не подключаем его на страницах с параметрами или полным адресом выдачи.
  if (location.search || location.hash || ref.href !== ref.origin + '/') return;
  const tracker = document.createElement('script');
  tracker.src = '/rb/script.js';
  tracker.dataset.siteId = document.currentScript.dataset.siteId;
  tracker.onload = () => window.rybbit?.event('search_entry', props);
  document.head.append(tracker);
})();
