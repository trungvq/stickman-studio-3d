import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import * as rig from "@stickman3d/rig/core";
import { DupeError, findAction, jsonTree, loadScene, treeLayers } from "@stickman3d/render";
import { genActionPath } from "./gen.mjs";
import { actionData, actionIndex, checkWorkspace, COMMON, libraryOf, worldData } from "./lib.mjs";

const roots = [];
after(() => roots.forEach((d) => rmSync(d, { recursive: true, force: true })));

const BASE = JSON.parse(readFileSync(join(COMMON.actions, "nod-once-3d.json"), "utf8"));
const act = (name, note = name) => ({ ...BASE, name, note });
/** Cảnh một người gọi `lip-t09-b` ở `actions/t09/lip/` */
const SCENE = {
  schemaVersion: rig.SCENE_VERSION,
  duration: 1,
  lens: { eye: [0, -400, -900], yaw: 0, pitch: 0, f: 1000 },
  cast: [
    {
      id: "a",
      world: { at: [0, 0, 0], yaw: 90 },
      tracks: [
        { clips: [{ action: "stand-3d", start: 0 }] },
        { clips: [{ action: "lip-t09-b", start: 0 }] },
      ],
    },
  ],
};

/** Repo video thử: `actions/` có gốc, `t09/`, `t09/lip/`, `.bak`, thư mục ẩn; `extra` thêm file (đường → JSON) */
function fake(extra = {}, pkg = {}) {
  const root = mkdtempSync(join(tmpdir(), "actions-tree-"));
  roots.push(root);
  const write = (p, j) => {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), typeof j === "string" ? j : JSON.stringify(j));
  };
  write("package.json", { name: "thu", type: "module", ...pkg });
  write("actions/goc-3d.json", act("goc-3d"));
  write("actions/t09/lip-t09-a.json", act("lip-t09-a"));
  write("actions/t09/lip/lip-t09-b.json", act("lip-t09-b"));
  write("actions/t09/lip-t09-a.json.bak", act("lip-t09-a", "bản cũ"));
  write("actions/.an/an-3d.json", act("an-3d"));
  // bản của repo đè bộ chung, nằm ở thư mục con
  write("actions/t01/nod-once-3d.json", act("nod-once-3d", "bản của repo"));
  for (const [p, j] of Object.entries(extra)) write(p, j);
  return root;
}

describe("cây actions/", () => {
  it("jsonTree: mọi tầng, tên không đuôi, bỏ `.bak` và mục ẩn; file của tầng trên đứng trước", () => {
    const root = fake();
    const { files, dupes } = jsonTree(join(root, "actions"));
    assert.deepEqual(Object.fromEntries(files), {
      "goc-3d": "goc-3d.json",
      "nod-once-3d": "t01/nod-once-3d.json",
      "lip-t09-a": "t09/lip-t09-a.json",
      "lip-t09-b": "t09/lip/lip-t09-b.json",
    });
    assert.deepEqual(dupes, []);
  });

  it("nạp hai lớp: hành động ở thư mục con có tên phẳng, repo đè bộ chung theo tên", () => {
    const root = fake();
    const a = actionData(root);
    assert.equal(a["lip-t09-b"].name, "lip-t09-b");
    assert.equal(a["nod-once-3d"].note, "bản của repo");
    assert.ok(a["bow-30-3d"], "bộ chung vẫn là lớp dưới");
    assert.equal(a["an-3d"], undefined);
    assert.deepEqual(Object.keys(worldData(root).actions).sort(), Object.keys(a).sort());
    const idx = actionIndex(root);
    assert.equal(idx.get("lip-t09-b").rel, "t09/lip/lip-t09-b.json");
    assert.equal(idx.get("lip-t09-b").layer, "repo");
    assert.equal(idx.get("bow-30-3d").layer, "common");
    const lib = Object.fromEntries(libraryOf(root).actions.map((e) => [e.name, e]));
    assert.equal(lib["lip-t09-a"].file, "t09/lip-t09-a.json");
    assert.equal(lib["nod-once-3d"].layer, "repo");
    assert.equal(lib["nod-once-3d"].raw.note, "bản của repo");
    assert.equal(lib["bow-30-3d"].file, "bow-30-3d.json");
  });

  it("stickman-render: `loadScene`, `findAction` tìm hành động trong thư mục con", () => {
    const root = fake();
    const dirs = [join(root, "actions"), COMMON.actions];
    assert.equal(findAction(dirs, "lip-t09-b"), join(root, "actions/t09/lip/lip-t09-b.json"));
    assert.throws(() => findAction(dirs, "khong-co"), /không có hành động khong-co/);
    const parsed = rig.parseScene(SCENE);
    assert.ok(parsed.success, parsed.error?.message);
    assert.deepEqual(Object.keys(loadScene(parsed.data, dirs).actions).sort(), [
      "lip-t09-b",
      "stand-3d",
    ]);
  });

  it("tên trùng giữa hai thư mục: nạp ném lỗi kể đủ hai đường; `onDupe` nhận dòng báo, lấy bản đầu", () => {
    const root = fake({ "actions/t10/lip-t09-a.json": act("lip-t09-a", "bản t10") });
    assert.throws(
      () => actionData(root),
      (e) =>
        e instanceof DupeError &&
        /`lip-t09-a` có ở actions\/t09\/lip-t09-a\.json, actions\/t10\/lip-t09-a\.json/.test(
          e.message,
        ),
    );
    assert.throws(() => findAction([join(root, "actions")], "goc-3d"), DupeError);
    const seen = [];
    const idx = treeLayers([join(root, "actions")], { onDupe: (lines) => seen.push(...lines) });
    assert.equal(seen.length, 1);
    assert.equal(idx.get("lip-t09-a").rel, "t09/lip-t09-a.json");
  });

  it("check: tên trùng là lỗi nhóm ref; clip gọi hành động ở thư mục con không báo thiếu", async () => {
    const scene = SCENE;
    const missing = structuredClone(scene);
    missing.cast[0].tracks[1].clips[0].action = "khong-co-3d";
    const ok = await checkWorkspace({
      dir: fake({ "scenes/canh.json": scene, "scenes/thieu.json": missing }),
      only: "ref",
    });
    const errs = (r) => r.problems.filter((p) => p.level === "lỗi").map((p) => p.msg);
    assert.ok(!errs(ok).some((m) => /lip-t09-b/.test(m)), errs(ok).join("\n"));
    assert.ok(
      errs(ok).some((m) =>
        /scenes\/thieu\.json: clip dùng actions\/khong-co-3d\.json không có/.test(m),
      ),
      errs(ok).join("\n"),
    );
    const dup = await checkWorkspace({
      dir: fake({ "scenes/canh.json": scene, "actions/t10/lip-t09-b.json": act("lip-t09-b") }),
      only: "ref",
    });
    const line = dup.problems.find((p) => /tên hành động `lip-t09-b`/.test(p.msg));
    assert.ok(line, JSON.stringify(dup.problems, null, 2));
    assert.equal(line.level, "lỗi");
    assert.equal(line.group, "ref");
    assert.match(line.msg, /actions\/t09\/lip\/lip-t09-b\.json, actions\/t10\/lip-t09-b\.json/);
  });

  it("stickman gen: hành động mới vào thư mục `stickman.folders` của id cảnh, file đã có ghi đúng chỗ cũ", () => {
    const root = fake({}, { stickman: { folders: "^(t\\d+|thu)" } });
    const at = (scene, name) => genActionPath(root, scene, name).slice(root.length + 1);
    assert.equal(at("t09-s004-quay", "sit-t09-s004-a-3d"), "actions/t09/sit-t09-s004-a-3d.json");
    assert.equal(at("thu-nen", "pour-thu-nen-b-3d"), "actions/thu/pour-thu-nen-b-3d.json");
    assert.equal(at("ban-do", "sit-ban-do-a-3d"), "actions/sit-ban-do-a-3d.json");
    // đã có ở chỗ khác trong cây: đè đúng chỗ ấy, không đẻ bản trùng tên
    assert.equal(at("t01-s001", "lip-t09-b"), "actions/t09/lip/lip-t09-b.json");
    assert.equal(at("t01-s001", "goc-3d"), "actions/goc-3d.json");
    const flat = fake();
    assert.equal(
      genActionPath(flat, "t09-s004", "sit-t09-s004-a-3d"),
      join(flat, "actions/sit-t09-s004-a-3d.json"),
    );
  });
});
