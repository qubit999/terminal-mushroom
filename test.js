// node test.js: install, hook timing and uninstall against a throwaway HOME.
"use strict";
const assert = require("assert");
const { execFileSync, spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const home = fs.mkdtempSync(path.join(os.tmpdir(), "tm-test-"));
const env = { ...process.env, HOME: home };
delete env.CLAUDE_CONFIG_DIR;
delete env.CODEX_HOME;
delete env.TERMINAL_MUSHROOM_MINUTES;
delete env.CLAUDE_PROJECT_DIR;
delete env.NO_COLOR;
const cli = path.join(__dirname, "terminal-mushroom.js");
const run = (...a) => execFileSync(process.execPath, [cli, ...a], { env, encoding: "utf8" });

// Someone else's hooks, including the desktop app's, which must survive untouched.
const claude = {
  model: "opus",
  statusLine: { type: "command", command: "/Applications/Mushroom.app/Contents/MacOS/Mushroom --agent-statusline" },
  hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "prettier --write" }] }] },
};
const codex = {
  hooks: { Stop: [{ hooks: [{ type: "command", command: "'/Applications/Mushroom.app/Contents/MacOS/Mushroom' --agent-hook codex", timeout: 5 }] }] },
};
const claudeFile = path.join(home, ".claude/settings.json");
const codexFile = path.join(home, ".codex/hooks.json");
fs.mkdirSync(path.dirname(claudeFile), { recursive: true });
fs.mkdirSync(path.dirname(codexFile), { recursive: true });
fs.writeFileSync(claudeFile, JSON.stringify(claude));
fs.writeFileSync(codexFile, JSON.stringify(codex));
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));

run("install");
run("install"); // twice must not duplicate
const ours = (cfg, ev) => cfg.hooks[ev].filter((g) => g.hooks.some((h) => h.command.includes("--terminal-mushroom-hook")));
for (const f of [claudeFile, codexFile]) {
  for (const ev of ["UserPromptSubmit", "PostToolUse", "Stop"]) assert.strictEqual(ours(read(f), ev).length, 1, `${f} ${ev}`);
}
assert.deepStrictEqual(read(claudeFile).hooks.PostToolUse[0], claude.hooks.PostToolUse[0], "foreign group stays first");
assert.deepStrictEqual(read(codexFile).hooks.Stop[0], codex.hooks.Stop[0]);
assert.deepStrictEqual(read(claudeFile + ".terminal-mushroom.bak"), claude, "backup is the original");

// The installed command, exactly as the tools run it.
const command = ours(read(claudeFile), "Stop")[0].hooks[0].command;
const hook = (input) => execFileSync("/bin/sh", ["-c", command], { env, input: JSON.stringify(input), encoding: "utf8" });
const state = path.join(home, ".terminal-mushroom/state/s1.json");
const age = (min) => {
  const s = read(state);
  s.start = Date.now() - min * 60_000;
  fs.writeFileSync(state, JSON.stringify(s));
};

hook({ session_id: "s1", hook_event_name: "UserPromptSubmit", prompt: "x" });
assert.strictEqual(hook({ session_id: "s1", hook_event_name: "PostToolUse" }), "", "quiet before five minutes");
age(4.9);
assert.strictEqual(hook({ session_id: "s1", hook_event_name: "PostToolUse" }), "");
age(5.1);
const out = JSON.parse(hook({ session_id: "s1", hook_event_name: "PostToolUse" }));
assert.deepStrictEqual(Object.keys(out), ["systemMessage"], "nothing Codex would reject");
assert.match(out.systemMessage, /It's got this\. Go refill your water\./);
assert.strictEqual(hook({ session_id: "s1", hook_event_name: "PostToolUse" }), "", "once per turn");

// Both tools draw colour.
const colorHook = (input, extra) => JSON.parse(execFileSync("/bin/sh", ["-c", command], { env: { ...env, CLAUDE_PROJECT_DIR: home, ...extra }, input: JSON.stringify(input), encoding: "utf8" }));
hook({ session_id: "c1", hook_event_name: "UserPromptSubmit" });
const cstate = path.join(home, ".terminal-mushroom/state/c1.json");
fs.writeFileSync(cstate, JSON.stringify({ start: Date.now() - 6 * 60_000, turn: null }));
const colored = colorHook({ session_id: "c1", hook_event_name: "PostToolUse" }).systemMessage;
assert(colored.includes("\x1b[38;2;210;50;50") && colored.includes("Go refill your water."), "colour");
assert.strictEqual(colored.split("\n").length, 21, "20 rows of two pixels, after the leading newline");
hook({ session_id: "c1", hook_event_name: "UserPromptSubmit" });
fs.writeFileSync(cstate, JSON.stringify({ start: Date.now() - 6 * 60_000, turn: null }));
assert(!colorHook({ session_id: "c1", hook_event_name: "PostToolUse" }, { NO_COLOR: "1" }).systemMessage.includes("\x1b"), "NO_COLOR respected");

hook({ session_id: "s1", hook_event_name: "UserPromptSubmit" });
age(6);
hook({ session_id: "s1", hook_event_name: "Stop" });
assert.strictEqual(hook({ session_id: "s1", hook_event_name: "PostToolUse" }), "", "a turn with no prompt starts fresh");

// Codex: a new turn id restarts the clock even if the prompt hook was missed.
hook({ session_id: "s1", turn_id: "t1", hook_event_name: "UserPromptSubmit" });
age(6);
assert.strictEqual(hook({ session_id: "s1", turn_id: "t2", hook_event_name: "PostToolUse" }), "");
assert.strictEqual(hook({ session_id: "s1", hook_event_name: "PostToolUse", junk: "{" }), "");
assert.strictEqual(execFileSync("/bin/sh", ["-c", command], { env, input: "not json", encoding: "utf8" }), "", "garbage in, silence out");

(async () => {
  // Parallel tool calls: exactly one of them shows the mushroom.
  hook({ session_id: "s1", hook_event_name: "UserPromptSubmit" });
  age(6);
  const outs = await Promise.all(Array.from({ length: 8 }, () => new Promise((resolve) => {
    const p = spawn("/bin/sh", ["-c", command], { env });
    let s = "";
    p.stdout.on("data", (d) => (s += d));
    p.on("close", () => resolve(s));
    p.stdin.end(JSON.stringify({ session_id: "s1", hook_event_name: "PostToolUse" }));
  })));
  assert.strictEqual(outs.filter(Boolean).length, 1, "exactly one winner");

  run("uninstall");
  assert.deepStrictEqual(read(claudeFile), claude, "settings.json back to the original");
  assert.deepStrictEqual(read(codexFile), codex, "hooks.json back to the original");
  assert(!fs.existsSync(path.join(home, ".terminal-mushroom")), "script folder gone");

  // Someone edits the files while we're installed: only our entries go, theirs stay, backup stays put.
  run("install");
  const later = { type: "command", command: "say done" };
  for (const f of [claudeFile, codexFile]) {
    const cfg = read(f);
    cfg.hooks.PostToolUse = [...(cfg.hooks.PostToolUse ?? []), { hooks: [later] }];
    fs.writeFileSync(f, JSON.stringify(cfg));
  }
  run("uninstall");
  const withLater = (orig) => {
    const c = structuredClone(orig);
    c.hooks.PostToolUse = [...(c.hooks.PostToolUse ?? []), { hooks: [later] }];
    return c;
  };
  assert.deepStrictEqual(read(claudeFile), withLater(claude), "their later hook survives, ours gone");
  assert.deepStrictEqual(read(codexFile), withLater(codex));
  assert.deepStrictEqual(read(claudeFile + ".terminal-mushroom.bak"), claude, "stale backup not restored");
  assert.deepStrictEqual(read(codexFile + ".terminal-mushroom.bak"), codex);

  // Files install created are removed again.
  fs.unlinkSync(codexFile);
  fs.unlinkSync(claudeFile);
  run("install");
  run("uninstall");
  assert(!fs.existsSync(codexFile) && !fs.existsSync(claudeFile), "created files removed");

  fs.rmSync(home, { recursive: true, force: true });
  console.log("ok");
})();
