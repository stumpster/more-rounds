// End-of-match roasts. Each player gets the one that fits them best, and no two
// players get the same one.
//
// score(t, m) says how well it fits: 0 or less means not at all, about 1 is a
// strong match. t is the player's tally (see newTally in server/tally.js) and
// m is { rounds, players, won, averageDealt }. Lines may use the tally too.

const pct = (t) => Math.round(100 * t.hits / t.fired);
const s = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const ROASTS = [
  { title: 'Danger to Scenery', score: (t) => t.fired >= 12 && pct(t) < 35 ? 1.4 - pct(t) / 35 : 0, lines: [
    (t) => `${s(t.fired, 'shot')}, ${s(t.hits, 'hit')}. The walls have asked for a restraining order.`,
    (t) => `${pct(t)}% accuracy. Closing both eyes might honestly help.`,
    (t) => `Missed ${s(t.fired - t.hits, 'time')}. The bullets were trying to escape.`] },
  { title: 'Pit Regular', score: (t, m) => t.pits >= 3 ? 0.4 + t.pits / m.rounds * 0.5 : 0, lines: [
    (t) => `Fell in the pit ${s(t.pits, 'time')}. They have started keeping a table free.`,
    (t) => `${s(t.pits, 'trip')} to the pit. It is the big red thing at the bottom.`,
    (t) => `${s(t.pits, 'fall')}. Gravity remains undefeated.`] },
  { title: 'Head in the Clouds', score: (t) => t.roof >= 2 ? 0.5 + t.roof / 6 : 0, lines: [
    (t) => `Headbutted the ceiling ${s(t.roof, 'time')}. The ceiling is considering legal action.`,
    (t) => `Hit the roof ${s(t.roof, 'time')}. Up is not always the answer.`] },
  { title: 'Own Worst Enemy', score: (t) => t.selfHits >= 2 ? 0.5 + t.selfHits / 5 : 0, lines: [
    (t) => `Shot themselves ${s(t.selfHits, 'time')}. The call was coming from inside the house.`,
    (t) => `Hit by their own bullets ${s(t.selfHits, 'time')}. At least somebody found the target.`] },
  { title: 'Friendly Fire Department', score: (t) => t.selfDamage >= 60 ? 0.35 + t.selfDamage / 220 : 0, lines: [
    (t) => `Dealt ${Math.round(t.selfDamage)} damage to themselves. A very committed rival.`,
    (t) => `${Math.round(t.selfDamage)} self-inflicted damage. The others could have just waited.`] },
  { title: 'Return to Sender', score: (t) => t.returned >= 2 ? 0.55 + t.returned / 5 : 0, lines: [
    (t) => `Had their own shots sent back into their face ${s(t.returned, 'time')}. Postage was included.`,
    (t) => `Fed ${s(t.returned, 'shot')} straight into a shield and then stood there to see what would happen.`] },
  { title: 'Double Agent', score: (t) => t.teamDamage >= 25 ? 0.6 + t.teamDamage / 150 : 0, lines: [
    (t) => `Dealt ${Math.round(t.teamDamage)} damage to their own team. The other side sends its thanks.`,
    (t) => `${Math.round(t.teamDamage)} damage to teammates. Somebody check which team they think they are on.`] },
  { title: 'Did It Themselves', score: (t) => t.suicides ? 0.75 + t.suicides * 0.25 : 0, lines: [
    (t) => `Finished themselves off ${s(t.suicides, 'time')}. Nobody else gets the credit.`,
    (t) => `${s(t.suicides, 'round')} lost to the deadliest player in the room: themselves.`] },
  { title: 'Health and Safety Case Study', score: (t) => t.hazards >= 3 ? 0.35 + t.hazards / 9 : 0, lines: [
    (t) => `Walked into the scenery ${s(t.hazards, 'time')}. The saw was not even hiding.`,
    (t) => `Injured by the level ${s(t.hazards, 'time')}. It was not even trying.`] },
  { title: 'Flat Packed', score: (t) => t.crushed ? 0.6 + t.crushed * 0.25 : 0, lines: [
    (t) => `Crushed by a slow-moving platform ${s(t.crushed, 'time')}. There was time to leave.`,
    (t) => `Squashed ${s(t.crushed, 'time')}. Easier to post now, at least.`] },
  { title: 'Umbrella Salesperson', score: (t) => t.shields >= 5 && t.useful / t.shields < 0.25 ? 1.1 - t.useful / t.shields * 3 : 0, lines: [
    (t) => `Raised ${s(t.shields, 'shield')} and blocked something with ${t.useful || 'none'} of them. Lovely light show, though.`,
    (t) => `Wasted ${s(t.shields - t.useful, 'shield')}. Bravely defended against the air.`] },
  { title: 'Never Read the Controls', score: (t, m) => t.shields === 0 && m.rounds >= 3 ? 0.95 : 0, lines: [
    () => 'Did not raise a shield once. It is the other mouse button.',
    () => 'Zero shields. Blocking was available the entire time.'] },
  { title: 'Early Bath', score: (t, m) => m.players > 2 && t.firstOut >= 2 ? 0.2 + t.firstOut / m.rounds : 0, lines: [
    (t) => `First one out in ${s(t.firstOut, 'round')}. Excellent view of everybody else playing.`,
    (t) => `Out first ${s(t.firstOut, 'time')}. Somebody has to warm up the bench.`] },
  { title: 'Blink and You Missed It', score: (t) => t.quickest < 5 ? 0.4 + (5 - t.quickest) / 5 : 0, lines: [
    (t) => `Lasted ${t.quickest.toFixed(1)} seconds in one round. The countdown was longer than the career.`,
    (t) => `Gone in ${t.quickest.toFixed(1)} seconds. Barely worth learning the name.`] },
  { title: 'Decorative', score: (t) => t.alive > 600 && t.idle / t.alive > 0.3 ? 0.3 + t.idle / t.alive : 0, lines: [
    (t) => `Did nothing at all for ${Math.round(t.idle / 60)} seconds. Several players mistook them for a barrel.`,
    (t) => `Stood still for ${Math.round(100 * t.idle / t.alive)}% of the match. A bold take on a movement game.`] },
  { title: 'Pacifist', score: (t, m) => t.dealt < m.averageDealt * 0.5 ? 0.95 - t.dealt / (m.averageDealt || 1) : 0, lines: [
    (t) => `${Math.round(t.dealt)} damage all match. Harsh language would have done more.`,
    (t) => `Dealt ${Math.round(t.dealt)} damage. The barrels contributed more.`] },
  { title: 'Moral Support', score: (t, m) => t.wins === 0 && m.rounds >= 3 ? 0.6 : 0, lines: [
    (t, m) => `Zero wins in ${s(m.rounds, 'round')}, and the most upgrades. Remarkable, really.`,
    () => 'No rounds won. Made everybody else look fantastic.'] },
  { title: 'Champion, Technically', score: (t, m) => m.won ? 0.45 : 0, lines: [
    (t) => `Won it all with ${pct(t) || 0}% accuracy. The trophy is asking for a recount.`,
    (t) => t.deaths ? `Winner. Also died ${s(t.deaths, 'time')}, so let us not get carried away.` : 'Never died once. Nobody likes a show-off.'] },
  // Fallbacks, so nobody gets away with it.
  { title: 'Suspiciously Average', score: () => 0.06, lines: [() => 'Not good enough to praise, not bad enough to roast. Somehow that is worse.'] },
  { title: 'Also Present', score: () => 0.05, lines: [() => 'Records confirm they were here. Witnesses are less sure.'] },
  { title: 'Forgettable', score: () => 0.04, lines: [() => 'We had a joke ready and then forgot who it was for.'] },
  { title: 'Under Investigation', score: () => 0.03, lines: [() => 'Nothing embarrassing on record. We will keep digging.'] },
  { title: 'Background Artist', score: () => 0.02, lines: [() => 'Blended in beautifully with the wallpaper.'] },
  { title: 'Participant', score: () => 0.01, lines: [() => 'There was going to be a medal. There is not.'] },
];
