// Works out which hint, if any, an offered card should carry.

const count = (list, id) => list.filter((x) => x === id).length;
const meets = (owned, requires) => requires.every((id) => count(owned, id) >= count(requires, id));

/**
 * { mythic, ready, partners } or null.
 * ready: taking this card completes the set, and `partners` are the owned cards it pairs with.
 * mythic: the set is a mythic's, so completing it grants the mythic on the spot.
 */
export function markFor(id, owned, catalog) {
  const partners = new Set();
  const taken = owned.some((o) => catalog[o]?.kind === 'mythic');   // only one mythic each
  let leads = false, mythic = false;
  for (const [goal, c] of Object.entries(catalog)) {
    if ((taken && c.kind === 'mythic') || owned.includes(goal) || count(owned, id) >= count(c.requires, id)) continue;   // done, or another copy adds nothing
    leads = true;
    mythic ||= c.kind === 'mythic';
    if (meets([...owned, id], c.requires)) for (const r of c.requires) if (r !== id || owned.includes(id)) partners.add(r);
  }
  return leads ? { mythic, ready: partners.size > 0, partners: [...partners] } : null;
}
