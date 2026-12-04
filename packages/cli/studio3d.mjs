// `stickman studio`: Studio 3D (`apps/studio3d`) chạy trên dev server Vite, gốc là repo video. Đọc cảnh, món, dáng tay,
// `worldData` và thư viện hai lớp (`GET /api/library`); ghi `scenes/` (`POST /api/scene`), `held/` (`POST /api/held`), `hands/`
// (`POST /api/hands`) và `actions/` (`POST /api/action`), cả bốn kiểm hash lúc nạp, vá JSON thô, giữ `.bak`; ảnh **Chép view** vào `tmp/studio3d/` (`POST /api/snap`); chạy khô một bộ sinh trên
// sân khấu thử của trang soi (`POST /api/gen`, docs/13-vai-tro-do.md mục 9.3).
// apps/studio3d/README.md.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  actionData,
  characterData,
  COMMON,
  heldOptions,
  libraryOf,
  sceneShotSpans,
  snapOptions,
  SOURCES,
  worldData,
} from "./lib.mjs";
import { formatLike, sha, writeWithBak } from "./rawjson.mjs";
import { actionTarget, FOLDER } from "@stickman3d/render";

export { sha, writeWithBak };

const HERE = dirname(fileURLToPath(import.meta.url));
/** Gói dùng chung giữa trang và file của repo video: một bản mỗi gói, lấy theo repo video */
const SHARED = /^(three|react|react-dom|zod|@stickman3d\/(rig|fx))(\/.*)?$/;
const NAME = /^[\w.-]+$/;

/** Thư mục thật của gói `name` thấy từ `from` (đi ngược lên qua các `node_modules`) */
function findPkg(from, name) {
  for (let d = resolve(from); ; d = dirname(d)) {
    const p = join(d, "node_modules", name);
    if (existsSync(join(p, "package.json"))) return realpathSync(p);
    if (dirname(d) === d) return null;
  }
}

/**
 * Rig, fx cho trang: bản repo video nạp (thiếu thì bản đi kèm CLI). Gói là cây nguồn
 * (`link:`, không nằm trong `node_modules`) thì trang lấy `src/`, cài từ registry thì `dist`. `tree` là gốc một monorepo
 * rig: lấy `src/` của nó.
 */
export function rigSources(root, tree) {
  const dirs = tree
    ? Object.fromEntries(["rig", "fx"].map((p) => [p, join(tree, "packages", p)]))
    : {
        fx: findPkg(root, "@stickman3d/fx") ?? findPkg(HERE, "@stickman3d/fx"),
      };
  dirs.rig ??= findPkg(root, "@stickman3d/rig") ?? findPkg(HERE, "@stickman3d/rig");
  const out = {};
  for (const [p, dir] of Object.entries(dirs)) {
    if (!dir) throw new Error(`Không thấy @stickman3d/${p} từ ${root} — pnpm install trước`);
    const src = !dir.split(sep).includes("node_modules") && existsSync(join(dir, "src/index.ts"));
    const at = (sub) => join(dir, src ? `src/${sub}.ts` : `dist/${sub}.js`);
    if (!existsSync(at("index")))
      throw new Error(`@stickman3d/${p} ở ${dir} chưa build (thiếu ${at("index")})`);
    out[p] = { dir, src, main: at("index"), ...(p === "rig" && { core: at("core/index") }) };
  }
  return out;
}

/** Lối vào `stickman.world` của `package.json` repo video: module có `worldOf(tên cảnh, ctx)` */
function worldEntry(root) {
  const pkg = join(root, "package.json");
  const rel = existsSync(pkg) && JSON.parse(readFileSync(pkg, "utf8")).stickman?.world;
  return rel ? join(root, rel) : null;
}

/** Prettier của repo video (thiếu thì bản đi kèm CLI), theo cấu hình của repo ấy */
async function prettierFor(root) {
  let p;
  try {
    p = createRequire(join(root, "package.json"))("prettier");
  } catch {
    p = await import("prettier");
  }
  return (file) => async (text) =>
    p.format(text, { ...(await p.resolveConfig(file)), filepath: file, parser: "json" });
}

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/** Hàng ghi theo từng file: mỗi lượt đọc – vá – ghi của một file chạy xong mới tới lượt sau */
const queues = new Map();
function serial(key, fn) {
  const run = (queues.get(key) ?? Promise.resolve()).then(fn);
  const tail = run.catch(() => {});
  queues.set(key, tail);
  tail.then(() => queues.get(key) === tail && queues.delete(key));
  return run;
}

/** Bỏ những chỗ studio được ghi (`cast[*].world.hands`, `cast[*].tracks`, `cast[*].baseMirror`, `items`) để so phần còn lại */
const outsideHands = (s) => ({
  ...s,
  items: undefined,
  schemaVersion: undefined,
  cast: Array.isArray(s?.cast)
    ? s.cast.map((c) => {
        if (!c || typeof c !== "object") return c;
        const o = { ...c, tracks: undefined, baseMirror: undefined };
        if (c.world) o.world = { ...c.world, hands: undefined };
        return o;
      })
    : s?.cast,
});

/**
 * Món `raw` (JSON thô của `held/`) với bản soạn `authored` ở khoá `authored.<group>.<variant>` (`null` là xoá).
 * `schemaVersion` cũ hơn bản nhỏ nhất của trường món mang (`minVersion`, `heldMinVersion` của rig: kiểu cầm có tên là 3,
 * `roles` là 4) thì lên bản ấy, không lên thêm
 */
export function heldWithAuthored(raw, group, variant, authored, minVersion) {
  const out = { ...raw };
  const all = { ...out.authored };
  const byVariant = { ...all[group] };
  if (authored) byVariant[variant] = authored;
  else delete byVariant[variant];
  if (Object.keys(byVariant).length) all[group] = byVariant;
  else delete all[group];
  if (Object.keys(all).length) out.authored = all;
  else delete out.authored;
  const need = minVersion(out);
  if (typeof out.schemaVersion === "number" && out.schemaVersion < need) out.schemaVersion = need;
  return out;
}

/**
 * Cảnh trên đĩa `disk` nhận `cast[*].world.hands`, `cast[*].tracks`, `cast[*].baseMirror` và `items` của bản studio `edited`;
 * phần khác phải trùng. Bản studio thiếu khoá nào thì khoá ấy trên đĩa giữ nguyên; xoá hết là gửi mảng rỗng, `items: null`
 * bỏ cả khoá `items`, `baseMirror: null` bỏ khoá `baseMirror` của người ấy.
 * `schemaVersion` số lớn hơn đĩa thì lên theo (trang nâng cảnh đời trước chỉ khác số ấy, `sceneVersionUp`)
 */
export function sceneWithHands(disk, edited) {
  const clean = (v) => JSON.parse(JSON.stringify(v));
  if (!isDeepStrictEqual(clean(outsideHands(disk)), clean(outsideHands(edited))))
    throw new HttpError(
      400,
      "studio chỉ ghi `cast[*].world.hands`, `cast[*].tracks`, `cast[*].baseMirror` và `items`; bản gửi lên đổi cả phần khác của cảnh",
    );
  const next = structuredClone(disk);
  next.cast.forEach((c, i) => {
    const hands = edited.cast[i].world?.hands;
    if (hands !== undefined) c.world.hands = hands;
    const tracks = edited.cast[i].tracks;
    if (tracks !== undefined) c.tracks = tracks;
    const mirror = edited.cast[i].baseMirror;
    if (mirror === null) delete c.baseMirror;
    else if (mirror !== undefined) c.baseMirror = mirror;
  });
  if (edited.items === null) delete next.items;
  else if (edited.items !== undefined) next.items = edited.items;
  const v = edited.schemaVersion;
  if (typeof v === "number" && typeof disk.schemaVersion === "number" && v > disk.schemaVersion)
    next.schemaVersion = v;
  return next;
}

/**
 * Chạy khô bộ sinh `kind` cho trang soi trên repo `root` (docs/13-vai-tro-do.md mục 9.3): tham số `params` (form của
 * `GEN_PAGES[kind].params`, thêm `angle` góc máy), người `who` (tên file `characters/`). Dựng lại cùng `stage` như trang, gọi
 * `run` với `o.stage` — `stickman.world` và `held/` cùng tên của repo không đọc. Trả `{ kind, ok, name, action, scene,
 * checks, lines }` (`scene` là cảnh thử đã có clip, `checks` dòng tự kiểm có `t`), kèm `roles` (`sit`), `pourer` (`pour`),
 * `path`, `clips`, `metrics`, `strips` (`walk` — không có `action`).
 * Tham số sai: 400; bộ sinh từ chối (lỗi tìm slot, ngoài tầm): 422; cả hai kèm `lines`
 */
export async function genRun(root, { kind, params = {}, who } = {}) {
  // `gen.mjs` kéo `@stickman3d/render`, `prettier`: chỉ nạp khi trang soi gọi
  const gen = await import("./gen.mjs");
  const { paramProblems } = await import("./gen-pages.mjs");
  const k = Object.hasOwn(gen.GEN_KINDS, kind) ? gen.GEN_KINDS[kind] : undefined;
  if (!k?.page)
    throw new HttpError(
      400,
      `bộ sinh lạ \`${kind}\`; có: ${Object.keys(gen.GEN_KINDS)
        .filter((n) => gen.GEN_KINDS[n].page)
        .join(", ")}`,
    );
  const bad = paramProblems(k.page.params, params);
  if (bad.length) throw new HttpError(400, `tham số sai: ${bad.join("; ")}`, { lines: bad });
  if (who !== undefined && (typeof who !== "string" || !NAME.test(who)))
    throw new HttpError(400, `\`who\` là tên file characters/, không phải \`${who}\``);
  // chỉ nhân vật: món của repo nạp trong `run`, sau khi `held` của sân khấu đè file cùng tên (`loadHeld`)
  const characters = characterData(root);
  const character = who === undefined ? undefined : characters[who];
  if (who !== undefined && !character)
    throw new HttpError(400, `không có nhân vật \`${who}\``, {
      lines: [`có: ${Object.keys(characters).join(", ")}`],
    });
  const fail = (e) =>
    e instanceof gen.GenError || /^(chai thử|sân khấu thử) hỏng/.test(e.message)
      ? new HttpError(422, e.message, { lines: e.message.split("\n") })
      : e;
  try {
    const st = k.page.stage(params, { name: who, character, actions: actionData(root) });
    const r = await k.run({
      ...k.page.call(params, st),
      // trang thử hiện bảng tự kiểm: luôn kiểm (đo hẹp), không clash
      check: true,
      dir: root,
      stage: gen.stageRun(st),
      dryRun: true,
    });
    return {
      kind,
      ok: r.ok,
      name: r.name,
      action: r.action,
      scene: r.scene,
      checks: r.checks,
      lines: r.lines,
      ...(r.roles && { roles: r.roles }),
      ...(r.pourer && { pourer: { part: r.pourer.part, lip: r.pourer.lip } }),
      ...(r.path && { path: r.path, clips: r.clips, metrics: r.metrics, strips: r.strips }),
    };
  } catch (e) {
    throw fail(e);
  }
}

/**
 * Cấu hình Vite của Studio 3D. `dir` là repo video; `tree` (tuỳ chọn) là monorepo rig mà trang lấy mã nguồn; `heldOut`
 * đổi hướng ghi món sang thư mục ấy và đọc nó phủ lên `held/`; `app` là thư mục app (mặc định bản đi kèm CLI).
 */
export function studio3dConfig({
  dir = ".",
  tree,
  heldOut = process.env.STUDIO3D_HELD_OUT,
  app = SOURCES.studio3d,
  tailnet = true,
} = {}) {
  const ROOT = resolve(dir);
  const HELD = join(ROOT, "held");
  const HANDS = join(ROOT, "hands");
  const ACTIONS = join(ROOT, "actions");
  const SNAPS = join(ROOT, "tmp", "studio3d");
  const HELD_OUT = heldOut ? resolve(heldOut) : null;
  const ENTRY = worldEntry(ROOT);
  const R = rigSources(ROOT, tree);
  const cacheDir = join(tmpdir(), "stickman-studio3d", sha(`${ROOT}|${app}`).slice(0, 12));
  const format = prettierFor(ROOT);

  /** JSON thô và hash các món `held/` (lớp `heldOut` đè): `worldData` parse bằng rig bản dựng, có thể bỏ trường mới */
  const heldRaw = () => {
    const raw = {};
    const hash = {};
    for (const d of [HELD, HELD_OUT])
      if (d && existsSync(d))
        for (const f of readdirSync(d).filter((f) => f.endsWith(".json"))) {
          const buf = readFileSync(join(d, f));
          raw[f.slice(0, -5)] = JSON.parse(buf.toString("utf8"));
          hash[f.slice(0, -5)] = sha(buf);
        }
    return { raw, hash };
  };

  /** JSON thô và hash các dáng tay `hands/` của repo (lớp chung đã ở `worldData`) */
  const handsRaw = () => {
    const raw = {};
    const hash = {};
    if (existsSync(HANDS))
      for (const f of readdirSync(HANDS).filter((f) => f.endsWith(".json"))) {
        const buf = readFileSync(join(HANDS, f));
        try {
          raw[f.slice(0, -5)] = JSON.parse(buf.toString("utf8"));
        } catch {
          continue;
        }
        hash[f.slice(0, -5)] = sha(buf);
      }
    return { raw, hash };
  };

  const json = (res, body, status = 200) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(JSON.stringify(body));
  };
  const readBody = async (req) => {
    if (!/^application\/json\b/.test(req.headers["content-type"] ?? ""))
      throw new HttpError(415, "gửi JSON (`content-type: application/json`)");
    const chunks = [];
    for await (const c of req) chunks.push(c);
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch (e) {
      throw new HttpError(400, `thân yêu cầu không phải JSON: ${e.message}`);
    }
  };
  const route = (fn) => async (req, res) => {
    try {
      json(res, await fn(req, new URL(req.url ?? "", "http://x").searchParams.get("name") ?? ""));
    } catch (e) {
      json(res, { error: e.message, ...e.extra }, e.status ?? 500);
    }
  };
  /** Bytes trên đĩa phải đúng hash lúc nạp */
  const fresh = (buf, hash, what) => {
    if (typeof hash !== "string") throw new HttpError(400, "thiếu `hash` của bản lúc nạp");
    if (buf === null || sha(buf) !== hash)
      throw new HttpError(
        409,
        `${what} đã đổi trên đĩa từ lúc nạp — nạp lại (R) rồi sửa lại, hay giữ bản mình để so`,
        { conflict: true, hash: buf && sha(buf) },
      );
  };

  const workspace = {
    name: "studio3d-workspace",
    configureServer(server) {
      const core = () =>
        R.rig.src ? server.ssrLoadModule(R.rig.core) : import(pathToFileURL(R.rig.core).href);

      // Tiếng của cảnh: tập có nhiều shot trỏ vào cảnh nhất, kèm độ dài cảnh và fps để xếp shot lên trục tập
      server.middlewares.use(
        "/api/sound",
        route(async (req, name) => {
          if (req.method !== "GET") throw new HttpError(405, "chỉ GET");
          const dir = join(ROOT, "episodes");
          let best = null;
          for (const f of existsSync(dir) ? readdirSync(dir) : []) {
            if (!f.endsWith(".json")) continue;
            let ep;
            try {
              ep = JSON.parse(readFileSync(join(dir, f), "utf8"));
            } catch {
              continue;
            }
            const n = (ep.shots ?? []).filter((s) => s.scene === name).length;
            if (n > (best?.n ?? 0)) best = { n, name: f.slice(0, -5), ep };
          }
          if (!best) return { episode: null };
          const durations = {};
          for (const s of best.ep.shots)
            if (s.scene && !(s.scene in durations))
              try {
                durations[s.scene] = JSON.parse(
                  readFileSync(join(ROOT, "scenes", `${s.scene}.json`), "utf8"),
                ).duration;
              } catch {
                durations[s.scene] = undefined;
              }
          let fps = 60;
          try {
            fps = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).stickman?.fps ?? 60;
          } catch {
            // không có package.json: giữ mặc định
          }
          return {
            episode: best.name,
            shots: best.ep.shots,
            audio: best.ep.audio ?? [],
            durations,
            fps,
          };
        }),
      );

      // File tiếng trong `assets/audio/`, chỉ đọc
      server.middlewares.use("/api/audio", (req, res) => {
        const base = join(ROOT, "assets", "audio");
        const file = resolve(
          base,
          new URL(req.url ?? "", "http://x").searchParams.get("file") ?? "",
        );
        if (!file.startsWith(base + sep) || !existsSync(file)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader("Cache-Control", "no-store");
        res.end(readFileSync(file));
      });

      server.middlewares.use("/api/scenes", (_req, res) => {
        const d = join(ROOT, "scenes");
        const names = existsSync(d)
          ? readdirSync(d)
              .filter((f) => f.endsWith(".json"))
              .map((f) => f.slice(0, -5))
              .sort()
          : [];
        json(res, { root: ROOT, world: ENTRY, names });
      });

      // hành động và nhân vật của cả hai lớp, mỗi mục ghi lớp; gốc không có `actions/`, `characters/` thì chỉ lớp chung
      server.middlewares.use(
        "/api/library",
        route(async (req) => {
          if (req.method !== "GET") throw new HttpError(405, "chỉ GET");
          const held = heldRaw();
          const hands = handsRaw();
          const data = worldData(ROOT);
          const lib = libraryOf(ROOT, data);
          // hash của file thắng (repo hay lớp chung): Lưu hành động của repo kiểm nó; `file` là đường dưới `actions/` của
          // lớp ấy (cây của repo: `t09/…`)
          const actionsHash = {};
          for (const a of lib.actions)
            if (existsSync(a.path)) actionsHash[a.name] = sha(readFileSync(a.path));
          return {
            root: ROOT,
            ...lib,
            actions: lib.actions.map(({ name, layer, file, raw }) => ({ name, layer, file, raw })),
            actionsHash,
            data,
            heldRaw: held.raw,
            heldHash: held.hash,
            handsRaw: hands.raw,
            handsHash: hands.hash,
            heldOpts: heldOptions(ROOT),
            heldOut: HELD_OUT,
          };
        }),
      );

      server.middlewares.use(
        "/api/scene",
        route(async (req, name) => {
          const file = join(ROOT, "scenes", `${name}.json`);
          if (!NAME.test(name) || !existsSync(file))
            throw new HttpError(404, `không có cảnh ${name}`);
          if (req.method === "GET") {
            const buf = readFileSync(file);
            const held = heldRaw();
            const hands = handsRaw();
            const data = worldData(ROOT);
            const snapOpts = snapOptions(ROOT);
            return {
              raw: JSON.parse(buf.toString("utf8")),
              hash: sha(buf),
              data,
              heldRaw: held.raw,
              heldHash: held.hash,
              handsRaw: hands.raw,
              handsHash: hands.hash,
              heldOpts: heldOptions(ROOT),
              snapOpts,
              // quãng lên hình của `episodes/`: vệt đo giật như `check`
              ...(!snapOpts.off &&
                !snapOpts.error && { snapSpans: sceneShotSpans(ROOT, name, data) }),
              heldOut: HELD_OUT,
            };
          }
          if (req.method !== "POST") throw new HttpError(405, "chỉ GET, POST");
          // ghi `cast[*].world.hands`, `cast[*].tracks`, `cast[*].baseMirror` và `items` của bản studio vào JSON thô trên đĩa
          const { hash, scene } = await readBody(req);
          return serial(file, async () => {
            const buf = readFileSync(file);
            fresh(buf, hash, "cảnh");
            const text = buf.toString("utf8");
            const next = sceneWithHands(JSON.parse(text), scene);
            const parsed = (await core()).parseScene(next);
            if (!parsed.success)
              throw new HttpError(
                400,
                `cảnh sau khi ghi không qua schema: ${parsed.error.message}`,
              );
            const out = await formatLike(text, next, (await format)(file));
            // đọc lại, so, ghi liền một mạch không `await`: người khác ghi trong lúc định dạng thì 409
            const now = readFileSync(file);
            fresh(now, hash, "cảnh");
            writeWithBak(file, out, now);
            return { file, raw: next, hash: sha(out) };
          });
        }),
      );

      // kiểu cầm soạn tay của một món × nhóm × biến thể (`authored: null` là xoá)
      server.middlewares.use(
        "/api/held",
        route(async (req, name) => {
          if (req.method !== "POST") throw new HttpError(405, "chỉ POST");
          const source = () =>
            [HELD_OUT, HELD]
              .map((d) => d && join(d, `${name}.json`))
              .find((f) => f && existsSync(f));
          if (!NAME.test(name) || !source()) throw new HttpError(404, `không có held/${name}.json`);
          const { group, variant, authored, hash } = await readBody(req);
          if (typeof group !== "string" || typeof variant !== "string")
            throw new HttpError(400, "thiếu `group` / `variant`");
          const out = join(HELD_OUT ?? HELD, `${name}.json`);
          const what = `held/${name}.json`;
          return serial(out, async () => {
            const src = source();
            const buf = src ? readFileSync(src) : null;
            fresh(buf, hash, what);
            const text = buf.toString("utf8");
            const rig = await core();
            const raw = heldWithAuthored(
              JSON.parse(text),
              group,
              variant,
              authored,
              rig.heldMinVersion,
            );
            const parsed = rig.parseHeldItem(raw);
            if (!parsed.success)
              throw new HttpError(400, `món sau khi ghi không qua schema: ${parsed.error.message}`);
            const body = await formatLike(text, raw, (await format)(join(HELD, `${name}.json`)));
            // như cảnh: đọc lại nguồn, so, ghi liền một mạch
            const at = source();
            const now = at ? readFileSync(at) : null;
            fresh(now, hash, what);
            writeWithBak(out, body, at === out ? now : null);
            return { file: out, item: raw, hash: sha(body) };
          });
        }),
      );

      // ảnh khung vẽ của **Chép view**: `tmp/studio3d/<cảnh>-<giây>s.png` của repo, ghi đè
      server.middlewares.use(
        "/api/snap",
        route(async (req, name) => {
          if (req.method !== "POST") throw new HttpError(405, "chỉ POST");
          if (!NAME.test(name) || !existsSync(join(ROOT, "scenes", `${name}.json`)))
            throw new HttpError(404, `không có cảnh ${name}`);
          const { png, t } = await readBody(req);
          if (typeof png !== "string" || !Number.isFinite(t))
            throw new HttpError(400, "thiếu `png` (base64) / `t`");
          const buf = Buffer.from(png, "base64");
          if (buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")
            throw new HttpError(400, "`png` không phải ảnh PNG");
          const file = join(SNAPS, `${name}-${t.toFixed(2)}s.png`);
          mkdirSync(SNAPS, { recursive: true });
          writeFileSync(file, buf);
          return { file };
        }),
      );

      // trang soi bộ sinh: dựng lại sân khấu thử từ `GEN_PAGES[kind].stage`, chạy khô `run` trên đó (không ghi `actions/`)
      server.middlewares.use(
        "/api/gen",
        route(async (req) => {
          if (req.method !== "POST") throw new HttpError(405, "chỉ POST");
          const body = await readBody(req);
          return serial("gen", () => genRun(ROOT, body));
        }),
      );

      // hành động của repo: file đã có trong cây `actions/` thì ghi đúng chỗ ấy, không thì `actions/[<dir>/]<tên>.json`
      // (`dir` thư mục con, bỏ trống là gốc). `hash: null` là file mới của repo (hành động lớp chung lưu lần đầu đè bản
      // chung; `create` thêm điều kiện tên chưa có ở cả hai lớp — Lưu thành hành động mới)
      server.middlewares.use(
        "/api/action",
        route(async (req, name) => {
          if (req.method !== "POST") throw new HttpError(405, "chỉ POST");
          if (!NAME.test(name)) throw new HttpError(400, `tên hành động \`${name}\` sai`);
          const { action, hash, create, dir } = await readBody(req);
          if (
            dir !== undefined &&
            dir !== null &&
            dir !== "" &&
            (typeof dir !== "string" || !FOLDER.test(dir))
          )
            throw new HttpError(
              400,
              `thư mục \`${dir}\` sai: chữ thường, số, gạch nối, cách nhau bằng /`,
            );
          let file;
          try {
            file = actionTarget(ACTIONS, name, dir || undefined);
          } catch (e) {
            throw new HttpError(409, e.message);
          }
          const common = join(COMMON.actions, `${name}.json`);
          const what = `actions/${relative(ACTIONS, file).split(sep).join("/")}`;
          return serial(file, async () => {
            const check = (now) => {
              if (hash === null) {
                if (now !== null)
                  throw new HttpError(
                    409,
                    `${what} đã có — nạp lại (R) rồi sửa, hay đặt tên khác`,
                    {
                      conflict: true,
                      hash: sha(now),
                    },
                  );
                if (create && existsSync(common))
                  throw new HttpError(409, `lớp chung đã có hành động \`${name}\` — đặt tên khác`);
              } else fresh(now, hash, what);
            };
            const buf = existsSync(file) ? readFileSync(file) : null;
            check(buf);
            const parsed = (await core()).parseAction(action);
            if (!parsed.success)
              throw new HttpError(400, `hành động không qua schema: ${parsed.error.message}`);
            const fmt = (await format)(file);
            // file mới của hành động lớp chung: viết theo lối của bản chung
            const like = buf ?? (!create && existsSync(common) ? readFileSync(common) : null);
            const body = like
              ? await formatLike(like.toString("utf8"), action, fmt)
              : await fmt(`${JSON.stringify(action, null, 2)}\n`);
            const now = existsSync(file) ? readFileSync(file) : null;
            check(now);
            writeWithBak(file, body, now);
            return { file, raw: action, hash: sha(body) };
          });
        }),
      );

      // dáng tay của thư viện: ghi `hands/<tên>.json` của repo (`hash: null` là dáng mới — file đã có thì 409)
      server.middlewares.use(
        "/api/hands",
        route(async (req, name) => {
          if (req.method !== "POST") throw new HttpError(405, "chỉ POST");
          const rig = await core();
          const why = rig.handShapeNameProblem(name);
          if (why) throw new HttpError(400, `tên dáng tay \`${name}\`: ${why}`);
          const { shape, hash } = await readBody(req);
          const file = join(HANDS, `${name}.json`);
          const what = `hands/${name}.json`;
          return serial(file, async () => {
            const buf = existsSync(file) ? readFileSync(file) : null;
            const check = (now) => {
              if (hash === null) {
                if (now !== null)
                  throw new HttpError(409, `${what} đã có — mở dáng ấy để sửa, hay đặt tên khác`, {
                    conflict: true,
                    hash: sha(now),
                  });
              } else fresh(now, hash, what);
            };
            check(buf);
            const parsed = rig.parseHandShape(shape);
            if (!parsed.success)
              throw new HttpError(400, `dáng tay không qua schema: ${parsed.error.message}`);
            const fmt = (await format)(file);
            const body = buf
              ? await formatLike(buf.toString("utf8"), shape, fmt)
              : await fmt(`${JSON.stringify(shape, null, 2)}\n`);
            const now = existsSync(file) ? readFileSync(file) : null;
            check(now);
            writeWithBak(file, body, now);
            return { file, shape, hash: sha(body) };
          });
        }),
      );
    },
  };

  /** Mỗi gói dùng chung một bản: tra từ repo video trước, rồi CLI, rồi rig */
  const bases = [ROOT, HERE, R.rig.dir].map((d) => join(d, "__studio3d__.js"));
  const shared = {
    name: "studio3d-shared",
    enforce: "pre",
    async resolveId(id, _importer, opts) {
      if (!SHARED.test(id)) return null;
      for (const b of bases) {
        const r = await this.resolve(id, b, { ...opts, skipSelf: true });
        if (r) return r;
      }
      return null;
    },
  };

  const alias = [
    { find: "virtual:stickman-world", replacement: ENTRY ?? join(app, "src/no-world.ts") },
    // trang soi bộ sinh: đúng bản mô tả của CLI đang chạy server (`/api/gen` dựng lại cùng sân khấu)
    { find: /^@stickman3d\/cli\/gen-pages$/, replacement: join(HERE, "gen-pages.mjs") },
    // cảnh three của repo nạp `remotion` gián tiếp thì nhận bản rỗng, như `hollowReact` của render
    { find: /^(remotion|@remotion\/[^/]+)(\/.*)?$/, replacement: join(app, "src/hollow.ts") },
  ];
  // cây nguồn: trang và cảnh của repo video cùng một bản rig mã nguồn (sửa rig là trang nạp lại)
  if (R.rig.src)
    alias.unshift(
      { find: /^@stickman3d\/rig\/core$/, replacement: R.rig.core },
      { find: /^@stickman3d\/rig$/, replacement: R.rig.main },
    );
  if (R.fx?.src) alias.unshift({ find: /^@stickman3d\/fx$/, replacement: R.fx.main });

  const trees = Object.values(R).map((r) => (r.src ? resolve(r.dir, "../..") : r.dir));
  return {
    root: app,
    cacheDir,
    clearScreen: false,
    plugins: tailnet ? [tailnetGate, shared, workspace] : [shared, workspace],
    resolve: { alias },
    server: {
      port: 5180,
      host: tailnet ? "0.0.0.0" : "localhost",
      allowedHosts: [".ts.net"],
      fs: { allow: [...new Set([app, HERE, ROOT, cacheDir, ...trees])] },
    },
  };
}

/** Máy gọi tới là chính máy này hay một máy trong tailnet (Tailscale: `100.64.0.0/10`, `fd7a:115c:a1e0::/48`) */
export function isTailnetOrLocal(addr = "") {
  const a = addr.toLowerCase().replace(/^::ffff:/, "");
  if (a === "::1" || a.startsWith("127.")) return true;
  if (a.startsWith("fd7a:115c:a1e0:")) return true;
  const m = /^100\.(\d+)\./.exec(a);
  return !!m && Number(m[1]) >= 64 && Number(m[1]) < 128;
}

/** Nghe mọi giao diện nhưng chỉ trả lời localhost và tailnet: trang có đường ghi `scenes/`, `held/`, `hands/`, `actions/` */
const tailnetGate = {
  name: "studio3d-tailnet",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (isTailnetOrLocal(req.socket.remoteAddress)) return next();
      res.statusCode = 403;
      res.end("Studio 3D chỉ mở cho localhost và tailnet; --host <địa chỉ> để mở ra mạng khác.");
    });
  },
};

/**
 * Chạy Studio 3D cho repo video `dir`. Mặc định nghe mọi giao diện nhưng chỉ trả lời localhost và tailnet (`tailnetGate`):
 * trang ghi thẳng `scenes/`, `held/`, `hands/`, `actions/` của repo. `host` khai (`--host`) là nghe đúng địa chỉ ấy, không chặn — mở cả
 * bốn đường ghi ra mạng ấy. `heldOut` trả về là thư mục ghi món khi đổi hướng (`STUDIO3D_HELD_OUT`).
 */
export async function serveStudio3d({ dir = ".", port = 5180, host, heldOut } = {}) {
  const { createServer } = await import("vite");
  const config = studio3dConfig({ dir, heldOut, tailnet: host === undefined });
  const server = await createServer({
    ...config,
    configFile: false,
    server: { ...config.server, port, ...(host !== undefined && { host }) },
  });
  await server.listen();
  const out = heldOut ?? process.env.STUDIO3D_HELD_OUT;
  return {
    server,
    root: resolve(dir),
    heldOut: out ? resolve(out) : null,
    urls: server.resolvedUrls,
  };
}
