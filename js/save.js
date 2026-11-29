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
  // Races are shared data: point each player back at the current definition of its race.
  G.P.forEach(P => {
    P.r = RACES.find(r => r.n == P.r.n) || P.r;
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

// The list of saves as HTML rows, each with Load (and Delete) buttons.
function saveList() {
  const idx = saveIndex();
  if (!idx.length) return '<p class=mu>No saved games yet.</p>';
  return idx
    .map(
      s =>
        `<div class=row><span><b>${esc(s.name)}</b> <span class=mu>turn ${s.turn}, ${esc(s.race)}, ${s.worlds} worlds, ` +
        `${new Date(s.when).toLocaleString()}</span></span><span>` +
        `<button data-a=load data-v="${esc(s.name)}">Load</button>` +
        `<button data-a=delsave data-v="${esc(s.name)}">Delete</button></span></div>`
    )
    .join('');
}
