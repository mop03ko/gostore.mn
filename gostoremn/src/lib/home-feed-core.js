'use strict';
(function () {
  const days = 7 * 86400;
  const batchSize = 24;
  const validId = id => typeof id === 'string' && /^tb-[0-9]{5,20}$/.test(id);
  const seconds = () => Math.floor(Date.now() / 1000);
  const fresh = (at, now) => Number.isInteger(at) && at > now - days && at <= now + 300;
  const storageKey = owner => 'gostore-home-history-v1:' + (owner || 'guest');
  const recommendationHistoryKey = 'gostore-recommendation-history-v1';

  function mergeHistory(sources, now = seconds()) {
    const seen = {}, opened = {};
    for (const source of sources) {
      for (const [id, at] of Object.entries(source?.seen || {})) {
        if (validId(id) && fresh(at, now)) seen[id] = Math.max(seen[id] || 0, at);
      }
      for (const [id, item] of Object.entries(source?.opened || {})) {
        if (validId(id) && fresh(item?.at, now) && typeof item.name === 'string' && item.name.trim() && item.at >= (opened[id]?.at || 0)) {
          opened[id] = { at: item.at, name: item.name.trim().slice(0, 120) };
        }
      }
    }
    return {
      seen: Object.fromEntries(Object.entries(seen).sort((a,b) => b[1]-a[1]).slice(0,1200)),
      opened: Object.fromEntries(Object.entries(opened).sort((a,b) => b[1].at-a[1].at).slice(0,24)),
    };
  }

  function orderProducts(products, seen, now = seconds(), random = Math.random) {
    const unseen = [], older = [], used = new Set();
    for (const product of products) {
      if (!validId(product?.id) || used.has(product.id)) continue;
      used.add(product.id);
      (fresh(seen[product.id],now) ? older : unseen).push(product);
    }
    for (let i=unseen.length-1;i>0;i--) {
      const j = Math.floor(random()*(i+1));
      [unseen[i],unseen[j]] = [unseen[j],unseen[i]];
    }
    older.sort((a,b)=>seen[a.id]-seen[b.id]);
    return [...unseen,...older];
  }

  function pageProducts(products, page) {
    const offset = (page-1)*batchSize;
    return { products: products.slice(offset,offset+batchSize), page, more: products.length > offset+batchSize };
  }

  function createHistory(owner, io, key = storageKey(owner)) {
    let history = mergeHistory([]), remote = mergeHistory([]), started, timer, syncing = false, changed = false, enabled = false;
    let preferenceRevision = 0;
    let writes = Promise.resolve();
    const save = () => {
      const value = JSON.stringify(history);
      writes = writes.then(() => io.write(key,value)).catch(() => {});
    };
    const absorb = value => { history = mergeHistory([history,value]); save(); };
    const differences = () => Object.entries(history.seen).flatMap(([id, at]) => {
      const item = history.opened[id];
      const opened = item && item.at > (remote.opened[id]?.at || 0);
      return at > (remote.seen[id] || 0) || opened ? [{ id, at, ...(opened ? { name:item.name, opened_at:item.at } : {}) }] : [];
    });
    const schedule = (delay = 1200) => {
      if (!enabled || !owner || !io.send || !io.isCurrent()) return;
      clearTimeout(timer);
      timer = setTimeout(() => void flush(),delay);
    };
    async function flush() {
      if (!enabled || !owner || !io.send || !io.isCurrent() || syncing) return;
      const events = differences().slice(0,48);
      if (!events.length) return;
      const revision = preferenceRevision;
      syncing = true;
      try {
        const response = await io.send(owner,events);
        if (revision !== preferenceRevision || !io.isCurrent()) return;
        if (!response.enabled) { enabled = false; return; }
        remote = mergeHistory([remote,response]);
        absorb(remote);
        if (differences().length) schedule(2000);
      } catch { schedule(12000); }
      finally { syncing = false; }
    }
    function load() {
      if (started) return started;
      const device = Promise.resolve().then(() => io.read(key)).then(raw => {
        history = mergeHistory([JSON.parse(raw || '{}'),history]);
        if (changed) save();
      }).catch(() => {});
      const revision = preferenceRevision;
      const account = owner && io.fetch ? io.fetch().then(value => {
        if (revision !== preferenceRevision || !io.isCurrent()) return;
        enabled = value.enabled === true;
        if (!enabled) return;
        remote = mergeHistory([remote,value]);
        absorb(remote);
        schedule();
      }).catch(() => {}) : Promise.resolve();
      let timeout;
      started = Promise.all([device,Promise.race([account,new Promise(resolve => { timeout=setTimeout(resolve,4500); })])]).then(() => {
        clearTimeout(timeout);
        if (owner) schedule();
        return history;
      });
      return started;
    }
    function mark(products, opened = false) {
      const at = seconds(), seen = {}, details = {};
      for (const product of products) {
        if (!validId(product?.id)) continue;
        seen[product.id] = at;
        if (opened && typeof product.name === 'string') details[product.id] = { at,name:product.name };
      }
      if (!Object.keys(seen).length) return;
      changed = true;
      history = mergeHistory([history,{ seen, opened:details }]);
      void load().then(() => { save(); schedule(); });
    }
    async function setSync(next) {
      if (!owner || !io.isCurrent()) return;
      await load();
      if (!io.isCurrent()) return;
      clearTimeout(timer);
      const revision = ++preferenceRevision;
      const response = await io.send(owner,[],next);
      if (revision !== preferenceRevision || !io.isCurrent()) return;
      enabled = response.enabled === true;
      remote = enabled ? mergeHistory([response]) : mergeHistory([]);
      if (enabled) { absorb(remote); schedule(); }
    }
    return { load, mark, flush, setSync, syncEnabled: () => enabled, current: () => history };
  }

  async function nextUnseenRecommendations(fetchPage, page, recent, displayed, cancelled) {
    let more = true;
    // Limit each load when successive pages contain only items already on screen or seen earlier.
    for (let attempt = 0; more && attempt < 3; attempt++) {
      const result = await fetchPage(page++);
      if (cancelled()) return null;
      more = result.more === true;
      const seen = recent(), now = seconds();
      const products = (result.products || []).filter(product => {
        const price = product?.mnt ?? product?.approx_mnt;
        const id = product?.id;
        if (!validId(id) || displayed.has(id) || fresh(seen[id], now) || product.sellable === false || !(price > 0)) return false;
        displayed.add(id);
        return true;
      });
      if (products.length) return { products, page, more };
    }
    return { products: [], page, more };
  }

  const core = { createHistory, mergeHistory, orderProducts, pageProducts, recommendationHistoryKey, nextUnseenRecommendations };
  if (typeof module === 'object' && module.exports) module.exports = core;
  else globalThis.homeFeedCore = core;
})();
