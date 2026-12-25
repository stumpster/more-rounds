// Example mod. Drop a .js file in this folder and restart the server.
// Files starting with "_" are ignored. Only the host needs the mod: players
// just open the link. See README.md for the full api.

export default function (api) {
  api.card({
    id: 'example:parting-gift',
    name: 'Parting Gift',
    desc: 'You explode when you die.',
    rarity: 'uncommon',
    stats: ['+Explode on death'],
    apply(stats) {},
    hooks: {
      onDeath({ game, player }) {
        game.blast(player.x, player.y, 230, 60, player, { knock: 2 });
      },
    },
  });

  // api.rules({ roundsToWin: 3 });
  // api.stats({ jumps: 2 });
}
