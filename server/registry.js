import { readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { normalizeMap } from '../shared/world.js';
import { BASE_STATS, RULES, OFFER_WEIGHT } from '../content/base.js';
import builtinCards from '../content/cards.js';
import builtinImpact from '../content/impact.js';
import builtinExtras from '../content/extras.js';
import builtinMythics from '../content/mythics.js';
import builtinCombos from '../content/combos.js';
import builtinWacky from '../content/wacky.js';
import builtinMaps from '../content/maps.js';

/** Everything a match can draw on: cards, maps, base stats and rules. */
export function createRegistry() {
  const reg = { cards: new Map(), maps: new Map(), baseStats: { ...BASE_STATS }, rules: { ...RULES } };

  const merge = (target, patch, what) => {
    for (const [k, v] of Object.entries(patch)) {
      if (!(k in target)) throw new Error(`unknown ${what} "${k}"`);
      if (!Number.isFinite(v)) throw new Error(`${what} "${k}" must be a number`);
      target[k] = v;
    }
  };

  reg.api = {
    card(c) {
      if (!c.id || !c.name || typeof c.apply !== 'function') throw new Error('a card needs id, name and apply(stats)');
      if (c.rarity === 'mythic') throw new Error(`card "${c.id}": use kind: 'mythic' instead of rarity`);   // other rarities from older mods are ignored
      const kind = c.kind ?? (c.requires?.length ? 'combo' : 'normal');
      if (!Object.hasOwn(OFFER_WEIGHT, kind)) throw new Error(`card "${c.id}": unknown kind "${kind}"`);
      if (c.requires && !Array.isArray(c.requires)) throw new Error(`card "${c.id}": requires must be a list of card ids`);
      if (kind === 'mythic' && !c.requires?.length) throw new Error(`card "${c.id}": a mythic needs requires`);
      reg.cards.set(c.id, { desc: '', stats: [], hooks: {}, requires: [], ...c, kind });
    },
    removeCard(id) { reg.cards.delete(id); },
    map(m) { const map = normalizeMap(m); reg.maps.set(map.id, map); },
    removeMap(id) { reg.maps.delete(id); },
    stats(patch) { merge(reg.baseStats, patch, 'stat'); },
    rules(patch) { merge(reg.rules, patch, 'rule'); },
  };

  builtinCards(reg.api);
  builtinWacky(reg.api);
  builtinExtras(reg.api);
  builtinImpact(reg.api);
  builtinCombos(reg.api);
  builtinMythics(reg.api);
  builtinMaps(reg.api);
  return reg;
}

export async function loadMods(reg, dir) {
  let files = [];
  try { files = await readdir(dir); } catch { /* no mods folder */ }
  for (const f of files.sort()) {
    if (!/\.m?js$/.test(f) || f.startsWith('_')) continue;
    try {
      const mod = await import(pathToFileURL(path.join(dir, f)).href);
      await mod.default(reg.api);
      console.log(`  mod loaded: ${f}`);
    } catch (e) {
      console.error(`  mod FAILED: ${f}: ${e.message}`);
    }
  }
  // Checked last, so a mod may require cards from a mod that loads after it.
  for (const c of reg.cards.values()) {
    const missing = c.requires.filter((id) => !reg.cards.has(id));
    if (missing.length) console.warn(`  card "${c.id}" can never be offered: no card called ${missing.join(', ')}`);
  }
}
