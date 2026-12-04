// Cây `actions/` của repo video: thư mục con tuỳ ý, tên hành động là tên file không đuôi và phải duy nhất trên cả cây —
// docs/05-repo-video.md#hai-lớp. Bộ chung phẳng đi cùng đường này như một cây không có thư mục con.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** `index.json` là bảng liệt kê của bộ chung; `.bak` là bản cũ Studio 3D, `gen` để lại */
const skip = (f) => f === "index.json" || f.endsWith(".bak");

/**
 * File `.json` dưới `dir`, mọi tầng: `files` tên không đuôi → đường tương đối (`t09/lip-t09-a.json`, gạch chéo xuôi),
 * `dupes` các tên có ở hơn một chỗ kèm mọi đường (bản trong `files` là đường đầu theo thứ tự duyệt). Thư mục, file bắt
 * đầu bằng `.` thì bỏ.
 */
export function jsonTree(dir) {
  const files = new Map();
  const dupes = new Map();
  const walk = (sub) => {
    let entries;
    try {
      entries = readdirSync(sub ? join(dir, sub) : dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    // file của tầng này trước thư mục con: bản ở gốc đứng đầu trong `dupes`
    for (const e of entries) {
      if (e.name.startsWith(".") || e.isDirectory() || !e.name.endsWith(".json") || skip(e.name))
        continue;
      const rel = sub ? `${sub}/${e.name}` : e.name;
      const name = e.name.slice(0, -5);
      if (files.has(name)) dupes.set(name, [...(dupes.get(name) ?? [files.get(name)]), rel]);
      else files.set(name, rel);
    }
    for (const e of entries)
      if (e.isDirectory() && !e.name.startsWith(".")) walk(sub ? `${sub}/${e.name}` : e.name);
  };
  if (existsSync(dir)) walk("");
  return { files, dupes: [...dupes].map(([name, rels]) => ({ name, rels })) };
}

/** Một dòng báo cho các tên trùng của `jsonTree`; `label` là thư mục như người đọc thấy (`actions`) */
export const dupeLines = (dupes, label = "actions") =>
  dupes.map(
    ({ name, rels }) =>
      `${label}/: tên hành động \`${name}\` có ở ${rels.map((r) => `${label}/${r}`).join(", ")} — tên phải duy nhất trên cả cây, đổi tên hay xoá bớt`,
  );

/** Lỗi ném khi một lớp có tên trùng mà người gọi không đưa `onDupe` */
export class DupeError extends Error {
  constructor(lines) {
    super(lines.join("\n"));
    this.lines = lines;
  }
}

/**
 * Hành động qua các lớp (lớp đầu thắng): tên → `{ path, rel, dir }`. Trùng tên trong một lớp thì gọi
 * `onDupe(dòng báo[], dir)`; không đưa thì ném `DupeError`.
 */
export function treeLayers(dirs, { onDupe } = {}) {
  const out = new Map();
  for (const dir of Array.isArray(dirs) ? dirs : [dirs]) {
    const { files, dupes } = jsonTree(dir);
    if (dupes.length) {
      const lines = dupeLines(dupes);
      if (onDupe) onDupe(lines, dir);
      else throw new DupeError(lines);
    }
    for (const [name, rel] of files)
      if (!out.has(name)) out.set(name, { path: join(dir, rel), rel, dir });
  }
  return out;
}

/** Đường dẫn thật của hành động `name` qua các lớp; không có thì ném lỗi kể đủ chỗ đã tìm */
export function findAction(dirs, name) {
  const hit = treeLayers(dirs).get(name);
  if (hit) return hit.path;
  const list = Array.isArray(dirs) ? dirs : [dirs];
  throw new Error(`không có hành động ${name} (${name}.json) trong ${list.join(", ")}`);
}

/** Thư mục con hợp lệ dưới `actions/`: `t09`, `t09/lip` — không `..`, không gạch chéo đầu, cuối */
export const FOLDER = /^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*$/;

/**
 * Chỗ ghi hành động `name` dưới `dir` (`actions/` của repo): file đã có ở đâu trong cây thì đúng chỗ ấy, không thì
 * `<dir>/<folder>/<name>.json` (`folder` rỗng là gốc). Trùng tên trong cây thì ném `DupeError`.
 */
export function actionTarget(dir, name, folder) {
  if (folder && !FOLDER.test(folder))
    throw new Error(
      `thư mục hành động \`${folder}\` sai: tên thư mục chữ thường, số, gạch nối, cách nhau bằng /`,
    );
  const hit = treeLayers([dir]).get(name);
  if (hit) return hit.path;
  return folder ? join(dir, folder, `${name}.json`) : join(dir, `${name}.json`);
}
