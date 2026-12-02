#!/usr/bin/env node
// A mushroom that pops up in Claude Code or Codex once a turn has run five minutes.
// Three hooks: UserPromptSubmit starts the clock, PostToolUse checks it, Stop clears it.

"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { isDeepStrictEqual } = require("util");

// Our entries are found by this flag, never by path, so a moved node or script still matches.
const FLAG = "--terminal-mushroom-hook";
const EVENTS = ["UserPromptSubmit", "PostToolUse", "Stop"];
const HOME = path.join(os.homedir(), ".terminal-mushroom");
const SCRIPT = path.join(HOME, "terminal-mushroom.js");
const STATE = path.join(HOME, "state");

const MESSAGE = "It's got this. Go refill your water.";

// The idle sprite's first frame, one letter per pixel; "." is transparent. Its white sticker
// outline ("a") is left out: in a terminal it is a halo on dark themes and invisible on light ones.
const PALETTE = { a: "ffffff", b: "751c1c", c: "d23232", d: "fcf2de", e: "d0c8b7", f: "a72828", g: "7a705b", h: "bdae8d", i: "000000", j: "fffbf4", k: "eedbb1" };
const PIXELS = `
...............aaaaaaaaa...............
............aaabbbbbbbbbaaa............
.........aaabbbcccccccccbbbaaa.........
.......aabbbccccccccccccccdbbbaa.......
.....aabbdddcccccccccccccccdddbbaa.....
....abbdddddccccccccccccccccccccbba....
...abccdddddcccccccccdddccccccccccba...
..abccccdddcccccccccdddddccccccccccba..
..abccccccccccccccccdddddcccccccccdba..
.abcccccccccccccccccdddddccccccccdddba.
.abccccccccccccccccccdddcccccccccdddba.
abcccccccccccccccccccccccccccccccddddba
abccccccccccccccccccccccccccccccccdddba
abcccccccccccccccccccccccccccccccccccba
abcccccccccccccccccccccccccccccccccccba
abcccccccccccccdddcccccccccccccccccccba
abcdddccccccccdddddccccccccccccccccccba
abeddddcccccccdddddcccccccccccdddcccfba
.abedddcccccccdddddccccccccccdddddcfba.
.abeeddccccccccdddcccccccccccddddeffba.
..abeeffffccccccccccccccccccceeeeefba..
...abfffffffffffffffffffffffffeeefba...
....abbfffffffffffffffffffffffffbba....
.....aabbbbbbbbbbbbbbbbbbbbbbbbbaa.....
.......aaghhhhhhhhhhhhhhhhhhhgaa.......
........aghhhhhhhhhijhhhhhhjhga........
........agkkkkkkkkkiikkkkkkikga........
........agkkkkkkkkkiikkkkkkikga........
........agkkgkkkkkkkkkkkkkkkkga........
........agkkgkkgkkkkkkkkkkkkkga........
........agkkhgghkkkkkkkkkkkkkga........
........agkkkhhkkkkkkkkkkkkkkga........
.........agkkkkkkkkkkkkkkkkkga.........
.........agkkkkkkkkkkkkkkkhgga.........
..........agkkkkkkhhhhhhhhgga..........
..........agkkkkkhgggggggggga..........
...........aghhhhgaaagggggga...........
............agggga...agggga............
.............aaaa.....aaaa.............`.trim().split("\n");

const rgb = (k) => PALETTE[k].match(/../g).map((h) => parseInt(h, 16)).join(";");

// Two pixels per cell: the top one colours the "▀", the bottom one its background.
// Terminal cells are about twice as tall as wide, so the pixels come out square.
// A code goes out only when a colour changes: Claude Code cuts hook output past about 10 KB.
function colorArt() {
  const rows = [];
  for (let y = 0; y < PIXELS.length; y += 2) {
    let line = "", fg = null, bg = null;
    const set = (f, b) => {
      if (f === fg && b === bg) return;
      const codes = [];
      if (b === null && bg !== null) codes.push("49");
      if (f !== fg && f !== null) codes.push(`38;2;${rgb(f)}`);
      if (b !== bg && b !== null) codes.push(`48;2;${rgb(b)}`);
      if (codes.length) line += `\x1b[${codes.join(";")}m`;
      fg = f ?? fg; bg = b;
    };
    for (let x = 0; x < PIXELS[y].length; x++) {
      const px = (row) => (row?.[x] === "a" ? "." : row?.[x] ?? ".");
      const t = px(PIXELS[y]), b = px(PIXELS[y + 1]);
      if (t === "." && b === ".") { set(fg, null); line += " "; }
      // Both colours on a full block. Codex drops the background of some space runs, and
      // Terminal.app's block glyphs leave a seam that shows whatever background is set.
      else if (t === b) { set(t, t); line += "█"; }
      else if (t === ".") { set(b, null); line += "▄"; }
      else if (b === ".") { set(t, null); line += "▀"; }
      // Lower half, not upper: Terminal.app draws "▀" a few pixels below the cell top.
      else { set(b, t); line += "▄"; }
    }
    rows.push(line.trimEnd() + "\x1b[0m");
  }
  rows[13] += `   ${MESSAGE}`; // beside the eyes
  return "\n" + rows.join("\n");
}

// Without colour: how much ink each pixel gets, from none to a full block.
const TONE = { b: 3, c: 2, d: 1, e: 1, f: 3, g: 3, h: 1, i: 3, j: 1, k: 1 };
const SHADE = " ░▓█";

// Half blocks keep the silhouette sharp. When two pixels share a cell the outline wins,
// otherwise the lighter one, so the spots don't sink into the red.
function monoArt() {
  const tone = (row, x) => TONE[row?.[x]] ?? 0;
  const rows = [];
  for (let y = 0; y < PIXELS.length; y += 2) {
    let line = "";
    for (let x = 0; x < PIXELS[y].length; x++) {
      const t = tone(PIXELS[y], x), b = tone(PIXELS[y + 1], x);
      if (t === b) line += SHADE[t];
      else if (!b && t >= 2) line += "▀";
      else if (!t && b >= 2) line += "▄";
      else line += SHADE[t === 3 || b === 3 ? 3 : Math.min(t, b) || Math.max(t, b)];
    }
    rows.push(line.trimEnd());
  }
  rows[13] += `   ${MESSAGE}`; // beside the eyes
  return "\n" + rows.join("\n");
}

// Claude Code and Codex both draw the colour; NO_COLOR and pipes get the shaded version.
const art = (color) => (color && !process.env.NO_COLOR ? colorArt() : monoArt());


const TOOLS = {
  claude: {
    name: "Claude Code",
    dir: process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"),
    file: "settings.json",
  },
  codex: {
    name: "Codex",
    dir: process.env.CODEX_HOME || path.join(os.homedir(), ".codex"),
    file: "hooks.json",
  },
};

const isOurs = (h) => typeof h?.command === "string" && h.command.includes(FLAG);
const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

// Both tools read the same shape: hooks.<Event> = [{ matcher?, hooks: [handler] }].
function removeOurs(config) {
  const hooks = config.hooks;
  if (!hooks || typeof hooks !== "object") return config;
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) continue;
    const kept = groups.flatMap((g) => {
      if (!Array.isArray(g?.hooks)) return [g];
      const rest = g.hooks.filter((h) => !isOurs(h));
      if (rest.length === g.hooks.length) return [g];
      return rest.length ? [{ ...g, hooks: rest }] : [];
    });
    if (kept.length) hooks[event] = kept;
    else delete hooks[event];
  }
  if (!Object.keys(hooks).length) delete config.hooks;
  return config;
}

// Appended, never inserted: Codex keys hook trust by group index, so shifting the
// person's own groups would send them back through review.
function addOurs(config, command) {
  removeOurs(config);
  config.hooks ??= {};
  for (const event of EVENTS) {
    (config.hooks[event] ??= []).push({ hooks: [{ type: "command", command, timeout: 5 }] });
  }
  return config;
}

function readConfig(file) {
  if (!fs.existsSync(file)) return {};
  const text = fs.readFileSync(file, "utf8");
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${file} is not valid JSON, so it was left alone.`);
  }
}

function writeConfig(file, config) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

function pick(args) {
  const named = Object.keys(TOOLS).filter((k) => args.includes(`--${k}`));
  if (named.length) return named;
  return Object.keys(TOOLS).filter((k) => fs.existsSync(TOOLS[k].dir));
}

// The first node on PATH, unresolved: Homebrew's execPath is a versioned Cellar path that
// the next `brew upgrade` deletes. An absolute path, because GUI-launched agents may not
// share the terminal's PATH.
function nodePath() {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    const p = path.join(dir, "node");
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch {}
  }
  return process.execPath;
}

function install(args) {
  const tools = pick(args);
  if (!tools.length) return console.log("Found neither ~/.claude nor ~/.codex. Nothing to do.");
  // Script first, configs second: a config pointing at a missing script errors on every tool call.
  fs.mkdirSync(STATE, { recursive: true });
  if (path.resolve(__filename) !== SCRIPT) fs.copyFileSync(__filename, SCRIPT);
  const command = `${quote(nodePath())} ${quote(SCRIPT)} ${FLAG}`;
  for (const key of tools) {
    const t = TOOLS[key];
    const file = path.join(t.dir, t.file);
    const config = readConfig(file);
    const bak = `${file}.terminal-mushroom.bak`;
    // Back up only the person's original, not a file that already holds our edit.
    if (fs.existsSync(file) && !fs.existsSync(bak) && !fs.readFileSync(file, "utf8").includes(FLAG)) {
      fs.copyFileSync(file, bak);
    }
    fs.mkdirSync(t.dir, { recursive: true });
    writeConfig(file, addOurs(config, command));
    console.log(`Added to ${t.name}: ${file}`);
    if (key === "codex") {
      console.log("  Codex asks you to review new hooks the next time it starts. Trust them, or it stays quiet there.");
    }
  }
  console.log(art(process.stdout.isTTY));
  console.log("\nSee you in five minutes. Undo any time with: npx terminal-mushroom uninstall");
}

function uninstall(args) {
  for (const key of pick(args)) {
    const t = TOOLS[key];
    const file = path.join(t.dir, t.file);
    if (!fs.existsSync(file)) continue;
    const config = readConfig(file);
    const before = JSON.stringify(config);
    removeOurs(config);
    if (JSON.stringify(config) === before) continue;
    const bak = `${file}.terminal-mushroom.bak`;
    let original;
    try { original = JSON.parse(fs.readFileSync(bak, "utf8")); } catch {}
    // Nothing else changed since install: put the original bytes back, formatting and all.
    if (original !== undefined && isDeepStrictEqual(original, config)) {
      fs.renameSync(bak, file);
    } else if (!Object.keys(config).length) {
      fs.unlinkSync(file); // emptied, so install created it
    } else {
      writeConfig(file, config);
    }
    console.log(`Removed from ${t.name}: ${file}`);
  }
  // The script goes only once no config points at it.
  const inUse = Object.values(TOOLS).some((t) => {
    try { return fs.readFileSync(path.join(t.dir, t.file), "utf8").includes(FLAG); } catch { return false; }
  });
  if (!inUse) fs.rmSync(HOME, { recursive: true, force: true });
  console.log("Bye. The desktop one has pixels: https://getmushroom.app");
}

// Runs on every tool call, so it never prints anything but the one message, never writes
// to stderr, and always exits 0. Codex rejects hook output with unknown fields.
function hook() {
  try {
    const input = JSON.parse(fs.readFileSync(0, "utf8"));
    const id = String(input.session_id || "none").replace(/[^\w.-]/g, "_");
    const turn = input.turn_id ?? null; // Codex only; a free check for a missed prompt
    const clock = path.join(STATE, `${id}.json`);
    const shown = path.join(STATE, `${id}.shown`);
    const now = Date.now();
    const start = () => {
      fs.mkdirSync(STATE, { recursive: true });
      fs.writeFileSync(clock, JSON.stringify({ start: now, turn }));
      fs.rmSync(shown, { force: true });
    };

    switch (input.hook_event_name) {
      case "UserPromptSubmit":
        start();
        prune(now);
        return;
      case "Stop":
        fs.rmSync(clock, { force: true });
        fs.rmSync(shown, { force: true });
        return;
      case "PostToolUse": {
        let state = null;
        try { state = JSON.parse(fs.readFileSync(clock, "utf8")); } catch {}
        // No clock means a turn that began without a prompt (a background task finishing,
        // a loop): start counting now rather than trust a stale start.
        if (!state || (turn && state.turn !== turn)) return start();
        const minutes = Number(process.env.TERMINAL_MUSHROOM_MINUTES) || 5;
        if (now - state.start < minutes * 60_000) return;
        // Parallel tool calls run this concurrently; the exclusive create lets exactly one win.
        fs.closeSync(fs.openSync(shown, "wx"));
        process.stdout.write(JSON.stringify({ systemMessage: art(true) }));
      }
    }
  } catch {}
}

// Sessions that ended without a Stop leave their files behind.
function prune(now) {
  for (const f of fs.readdirSync(STATE)) {
    const p = path.join(STATE, f);
    if (now - fs.statSync(p).mtimeMs > 2 * 86_400_000) fs.rmSync(p, { force: true });
  }
}

const args = process.argv.slice(2);
if (args.includes(FLAG)) hook();
else if (args[0] === "install") install(args);
else if (args[0] === "uninstall") uninstall(args);
else if (args[0] === "preview") console.log(art(process.stdout.isTTY));
else {
  console.log(`terminal-mushroom: a break nudge for long Claude Code and Codex turns

  install     add the hooks (to both tools, or pass --claude / --codex)
  uninstall   remove them, and only them
  preview     show the mushroom`);
}
