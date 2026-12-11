// Live smoke test against a REAL running Bitwig (or Ableton) session.
// Use a DISPOSABLE, empty project: it creates two clips in slots 1-2 of one track and deletes them again.
//
//   cd mcp-server && npm run build
//   DAW_MCP_LIVE=1 npm run test:live            (PowerShell: $env:DAW_MCP_LIVE=1; npm run test:live)
//
// Optional: DAW_LIVE_TRACK=<1-based track index> (default: first Instrument track), DAW_LIVE_DAW=bitwig|ableton,
// DAW_LIVE_PROJECT=<path of the open .bwproject> to also check save_project writes the file.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import fs from "node:fs";
import path from "node:path";

// Peak amplitude (0..1) of a PCM WAV (16/24-bit) or float32 WAV.
function wavPeak(file) {
  const buf = fs.readFileSync(file);
  let at = 12, bits = 16, tag = 1, start = 0, size = 0;
  while (at + 8 <= buf.length) {
    const id = buf.toString("ascii", at, at + 4), len = buf.readUInt32LE(at + 4);
    if (id === "fmt ") { tag = buf.readUInt16LE(at + 8); bits = buf.readUInt16LE(at + 22); }
    if (id === "data") { start = at + 8; size = Math.min(len, buf.length - start); break; }
    at += 8 + len + (len & 1);
  }
  const bytes = bits / 8;
  let peak = 0;
  for (let i = start; i + bytes <= start + size; i += bytes) {
    let v;
    if (tag === 3) v = buf.readFloatLE(i);
    else if (bits === 24) { const raw = buf[i] | (buf[i + 1] << 8) | (buf[i + 2] << 16); v = (raw & 0x800000 ? raw - 0x1000000 : raw) / 8388608; }
    else v = buf.readInt16LE(i) / 32768;
    peak = Math.max(peak, Math.abs(v));
  }
  return peak;
}

if (process.env.DAW_MCP_LIVE !== "1") {
  console.error("Refusing to run: set DAW_MCP_LIVE=1 and open an empty, disposable project first.");
  process.exit(2);
}

const daw = process.env.DAW_LIVE_DAW ? { daw: process.env.DAW_LIVE_DAW } : {};
const client = new Client({ name: "daw-mcp-live-smoke", version: "1" }, { capabilities: {} });
await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], stderr: "ignore" }));

const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : detail ? "  -> " + detail : ""}`);
};
const call = async (name, args = {}) => {
  const res = await client.callTool({ name, arguments: { ...daw, ...args } });
  const text = (res.content ?? []).map((part) => part.text ?? "").join("");
  let data = text;
  try { data = JSON.parse(text); } catch { /* plain-text reply */ }
  return { isError: !!res.isError, data, text };
};
const notesOf = (reply) => (reply.data?.clips?.[0]?.notes ?? []).map((n) => [...n]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const same = (got, want) =>
  got.length === want.length &&
  got.every((n, i) => n[0] === want[i][0] && n[1] === want[i][1] && Math.abs(n[2] - want[i][2]) <= 1 && Math.abs(n[3] - want[i][3]) < 0.01);

const created = [];
let track;
try {
  const daws = await call("get_daws");
  const target = daw.daw ?? daws.data?.summary?.defaultDaw;
  const connected = daws.data?.daws?.find((d) => d.daw === target)?.connected;
  check(`connect to ${target}`, connected === true, "DAW not connected; open the project and enable the extension");
  if (connected !== true) throw new Error("not connected");

  const info = await call("get_project_info");
  check("project info readable", !info.isError && typeof info.data?.bpm === "number", info.text);

  const tracks = await call("list_tracks");
  const list = Array.isArray(tracks.data) ? tracks.data : [];
  track = Number(process.env.DAW_LIVE_TRACK) || list.find((t) => t.type === "Instrument")?.index;
  check("track to test on", Number.isInteger(track), "no Instrument track found; set DAW_LIVE_TRACK");
  if (!Number.isInteger(track)) throw new Error("no track");

  for (const slotIndex of [1, 2]) {
    const made = await call("batch_create_clips", { clips: [{ trackIndex: track, slotIndex, lengthInBeats: 4, name: `live-smoke ${slotIndex}` }] });
    const ok = made.data?.success === true;
    check(`create clip in slot ${slotIndex} (refuses to overwrite)`, ok, made.text.slice(0, 200));
    if (!ok) throw new Error("create failed");
    created.push({ trackIndex: track, slotIndex });
  }
  const [a, b] = created;

  const original = [[0, 60, 100, 1], [1, 64, 90, 1], [2, 67, 80, 1.5]];
  await call("batch_set_notes", { ...a, notes: original });
  const bNotes = [[0, 72, 64, 2]];
  await call("batch_set_notes", { ...b, notes: bNotes });

  check("insert + read back exact notes", same(notesOf(await call("batch_get_notes", a)), original));

  // Re-writing a note with a shorter duration must replace it, not leave the old note's tail behind
  // (needs the extension built after the setNote clear-first fix).
  await call("batch_set_notes", { ...a, notes: [[1, 64, 50, 0.5]] });
  const modified = [[0, 60, 100, 1], [1, 64, 50, 0.5], [2, 67, 80, 1.5]];
  check("modify one note via batch_set_notes, no stray tail", same(notesOf(await call("batch_get_notes", a)), modified));

  await call("batch_clear_notes", { ...a, notes: [{ x: 2, y: 67 }] });
  check("delete one note", same(notesOf(await call("batch_get_notes", a)), modified.filter((n) => n[1] !== 67)));

  check("unrelated clip untouched", same(notesOf(await call("batch_get_notes", b)), bNotes));

  const dup = await call("batch_create_clips", { clips: [{ trackIndex: track, slotIndex: 1, lengthInBeats: 4 }] });
  check("refuses to overwrite an occupied slot", dup.data?.success === false, dup.text.slice(0, 200));
} catch (err) {
  if (!String(err.message).match(/not connected|no track|create failed/)) check("unexpected error", false, String(err));
} finally {
  if (created.length) {
    await call("batch_delete_clips", { clips: created });
    // Deletes settle asynchronously in Bitwig: a list right after the delete can still show the clip.
    let left;
    for (let attempt = 0; attempt < 6; attempt++) {
      left = await call("batch_list_clips", { trackIndex: track });
      if (!JSON.stringify(left.data).includes("live-smoke")) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    check("cleanup: test clips removed", !JSON.stringify(left.data).includes("live-smoke"), left.text.slice(0, 200));
  }
  if (process.env.DAW_LIVE_PROJECT && process.env.DAW_LIVE_RENDER === "1") {
    // Optional and AUDIBLE: plays a 4-note clip for ~5 s and checks Bitwig's Master Recording wrote a non-silent WAV.
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const dir = path.join(path.dirname(process.env.DAW_LIVE_PROJECT), "master-recordings");
    const known = new Set(fs.existsSync(dir) ? fs.readdirSync(dir) : []);
    const pos = { trackIndex: track, slotIndex: 1 };
    const bpm = (await call("get_project_info")).data?.bpm ?? 110;
    await call("batch_create_clips", { clips: [{ ...pos, lengthInBeats: 4, name: "live-smoke render" }] });
    await call("batch_set_notes", { ...pos, notes: [[0, 60, 100, 1], [1, 64, 100, 1], [2, 67, 100, 1], [3, 72, 100, 1]] });
    await call("master_recording", { action: "start" });
    await sleep(800);
    await call("launch_clip", pos);
    await sleep(Math.round((4 * 60 / bpm) * 1000) + 800);
    await call("stop_clip", { trackIndex: track });
    await sleep(1500);
    await call("master_recording", { action: "stop" });
    await sleep(2500);
    await call("batch_delete_clips", { clips: [pos] });
    const fresh = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((name) => !known.has(name) && name.endsWith(".wav"));
    const peak = fresh.length ? wavPeak(path.join(dir, fresh[0])) : -Infinity;
    check("master_recording writes a non-silent WAV", fresh.length === 1 && peak > 0.005, `files=${fresh.length} peak=${peak}`);
  }
  if (process.env.DAW_LIVE_PROJECT) {
    // Optional: DAW_LIVE_PROJECT=<path to the open project's .bwproject file> checks that save_project really writes it.
    const before = fs.statSync(process.env.DAW_LIVE_PROJECT).mtimeMs;
    const saved = await call("save_project");
    let after = before;
    for (let attempt = 0; attempt < 10 && after === before; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      after = fs.statSync(process.env.DAW_LIVE_PROJECT).mtimeMs;
    }
    check("save_project writes the project file", saved.data?.success === true && after > before, saved.text.slice(0, 200));
  }
  await client.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} of ${results.length} checks FAILED` : `\nAll ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
