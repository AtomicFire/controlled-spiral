// Saving and loading games in the browser's local storage. Each save is stored under its own
// key; SAVE_INDEX lists them (name, turn, race, time). The latest turn is also autosaved.

const SAVE_INDEX = 'scg-saves';
const SAVE_PREFIX = 'scg-save:';
const AUTOSAVE = 'Autosave';

// Storage can be unavailable (private windows, blocked site data), so every access is guarded.
function saveIndex() {
  try {
    return JSON.parse(localStorage.getItem(SAVE_INDEX)) || [];
  } catch (e) {
    return [];
  }
}

// Save the current game as `name` (replacing any save of that name). Returns '' or an error.
function saveGame(name) {
  name = (name || '').trim().slice(0, 40);
  if (!name) return 'Give the save a name.';
  const data = JSON.stringify({ v: 1, G, GAL, n: NPL });
  try {
    localStorage.setItem(SAVE_PREFIX + name, data);
    const idx = saveIndex().filter(s => s.name != name);
    idx.unshift({ name, turn: G.turn, race: G.P[0].r.n, when: Date.now(), worlds: G.pl.filter(p => p.o == 0).length });
    localStorage.setItem(SAVE_INDEX, JSON.stringify(idx));
    return '';
  } catch (e) {
    return 'Could not save: browser storage is full or unavailable.';
  }
}

// Load the save called `name`. Returns '' or an error.
function loadGame(name) {
  let data;
  try {
    data = JSON.parse(localStorage.getItem(SAVE_PREFIX + name));
  } catch (e) {
    data = null;
  }
  if (!data || !data.G) return 'That save could not be read.';
  setGalaxySize(data.n);
  GAL = data.GAL;
  G = data.G;
  G.cfg = { rivals: G.P.length - 1, shape: 'spiral', win: 'half', ...G.cfg }; // older saves
  // Saves from before world types: give every world a type and new minerals (worlds already
  // settled get at least a homeworld's share, so nobody's economy collapses on loading).
  G.pl.forEach(p => {
    if (p.wt != null) return;
    rollMinerals(p);
    if (p.o >= 0) p.c = p.c.map((v, k) => Math.max(v, HOME_MINERALS[k]));
    if (p.o >= 0 && p.fac + p.mn >= 6) p.port = true; // developed worlds get the starport they'd have built
  });
  G.pools = G.pools || [];
  G.empire = G.empire || DEFAULT_EMPIRE; // (older saves have no empire name)
  // Older saves have no ship styles: you get the default, each rival the next one along.
  G.P.forEach((P, o) => (P.style = P.style || SHIP_STYLES[o % SHIP_STYLES.length][0]));
  setVictory(G.cfg.win);
  // Races are shared data: point each player back at the current definition of its race.
  G.P.forEach(P => {
    P.r = RACES.find(r => r.n == P.r.n) || P.r;
    // Older saves had a focus field instead of a goal tech: aim for that field's next tech.
    if (!P.goal) P.goal = techId(P.fld || 'w', P.t[P.fld || 'w'] + 1);
    delete P.fld;
  });
  Object.assign(G, { arm: false, hover: null, bview: null, menu: false, nc: 0 });
  $('#ov').style.display = 'none';
  render();
  return '';
}

function deleteSave(name) {
  try {
    localStorage.removeItem(SAVE_PREFIX + name);
    localStorage.setItem(SAVE_INDEX, JSON.stringify(saveIndex().filter(s => s.name != name)));
  } catch (e) {}
}

// Save list state: the save waiting for a delete confirmation, and a message to show.
const SAVE_UI = { del: null, msg: '' };

// The list of saves as HTML rows, each with Load and Delete buttons. Delete asks for a second
// click in the row (browser dialogs aren't available everywhere).
function saveList() {
  const idx = saveIndex();
  const msg = SAVE_UI.msg ? `<p class=mu>${SAVE_UI.msg}</p>` : '';
  if (!idx.length) return msg + '<p class=mu>No saved games yet.</p>';
  return (
    msg +
    idx
      .map(s => {
        const n = esc(s.name);
        const asking = SAVE_UI.del == s.name;
        const buttons = asking
          ? `<span class=bd>Delete for good?</span> <button data-a=delyes data-v="${n}" class=on>Yes, delete</button><button data-a=delno data-v="${n}">Keep</button>`
          : `<button data-a=load data-v="${n}">Load</button><button data-a=delsave data-v="${n}">Delete</button>`;
        return (
          `<div class=row><span><b>${n}</b> <span class=mu>${dateText(s.turn)}, ${esc(s.race)}, ${s.worlds} worlds, ` +
          `${new Date(s.when).toLocaleString()}</span></span><span>${buttons}</span></div>`
        );
      })
      .join('')
  );
}
