// Nướng tóc từ lưới mẫu dựng bằng dải tóc phẳng (hair card) ra một bộ lọn của `SCULPT_CARDS` (`core/sculptCards.ts`):
// Blender đọc mẫu, tách dải theo đảo UV, căn đầu ma-nơ-canh vào sọ rig và chuyển mép dải sang sọ đơn vị (`nuong-toc/chuyen.py`);
// mẫu dựng khối (`--lane`) thì mỗi đảo UV là một tấm, cắt lớp từ ngôi và chia làn thành lọn;
// lọn dựng bằng chính `cardRings` của rig, bỏ lọn không lộ ra (`nuong-toc/loc.py`), lấy mẫu lại, nới bề ngang, mã base64;
// ảnh soi năm góc mẫu / lọn đã nướng (`nuong-toc/xem.py`). Cần Blender trên PATH và `pnpm --filter @stickman3d/rig build`.
// node tools/nuong-toc.mjs <mẫu.fbx|.blend|.glb|.obj> --set <tên> [--hair Hair] [--head Dummy] [--crop auto|<số>]
//   [--klat 1.17] [--min 0.08] [--widen 1.4] [--rows 9] [--thick 0.35] [--taper 0.3] [--mirror] [--rest] [--lane <bề ngang>]
//   [--crown 1] [--floor=<y>] [--tuck 0]
//   [--shell '{"front":38,"ear":4,"sideburn":28,"nape":-24,"volume":0.06}'] [--out tmp/nuong-toc/<tên>] [--write "<mô tả>"]
// Xem README § Nướng tóc, docs/12-trang-phuc-3d.md#lọn-nướng-từ-lưới-mẫu.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const ROOT = resolve(import.meta.dirname, "..");
const HERE = join(ROOT, "tools/nuong-toc");
const core = await import(join(ROOT, "packages/rig/dist/core/index.js"));
const rig = await import(join(ROOT, "packages/rig/dist/index.js"));

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    set: { type: "string" },
    hair: { type: "string", default: "Hair" },
    head: { type: "string", default: "Dummy" },
    crop: { type: "string", default: "auto" },
    klat: { type: "string", default: "1.17" },
    min: { type: "string", default: "0.08" },
    widen: { type: "string", default: "1.4" },
    rows: { type: "string", default: "9" },
    thick: { type: "string", default: "0.35" },
    taper: { type: "string", default: "0.3" },
    mirror: { type: "boolean", default: false },
    rest: { type: "boolean", default: false },
    lane: { type: "string", default: "0" },
    crown: { type: "string", default: "1" },
    floor: { type: "string", default: "none" },
    tuck: { type: "string", default: "0" },
    shell: {
      type: "string",
      default: '{"front":38,"ear":4,"sideburn":28,"nape":-24,"volume":0.06}',
    },
    out: { type: "string" },
    write: { type: "string" },
  },
});
const model = positionals[0] && resolve(positionals[0]);
if (!model || !o.set || !/^[a-zA-Z][a-zA-Z0-9]*$/.test(o.set)) {
  console.error(
    "dùng: node tools/nuong-toc.mjs <mẫu.fbx|.blend|.glb|.obj> --set <tên camelCase> [cờ…] — xem đầu file",
  );
  process.exit(1);
}
const OUT = resolve(o.out ?? join(ROOT, "tmp/nuong-toc", o.set));
mkdirSync(OUT, { recursive: true });
const at = (f) => join(OUT, f);
const SK = core.SKULL3;

function blender(script, args) {
  const r = spawnSync(
    "blender",
    [
      "-b",
      "--factory-startup",
      "--disable-autoexec",
      "-noaudio",
      "--python-exit-code",
      "1",
      "-P",
      join(HERE, script),
      "--",
      ...args,
    ],
    {
      encoding: "utf8",
      maxBuffer: 1 << 26,
    },
  );
  const said = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  if (r.status !== 0) {
    console.error(said.split("\n").slice(-25).join("\n"));
    throw new Error(`blender ${script} lỗi (mã ${r.status ?? r.error?.message})`);
  }
  for (const l of said.split("\n")) if (/^(chuyen|loc):/.test(l)) console.log(l);
}

// 1. mặt sọ rig theo lưới hướng fibonacci
const fib = (n) =>
  Array.from({ length: n }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / n,
      r = Math.sqrt(1 - y * y),
      a = i * Math.PI * (3 - Math.sqrt(5));
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
writeFileSync(
  at("skull.json"),
  JSON.stringify({ SKULL3: SK, pts: fib(6000).map((d) => core.humanSkull(d)) }),
);

// 2. chuyển mép dải sang sọ đơn vị
blender("chuyen.py", [
  model,
  at("skull.json"),
  at("chuyen.json"),
  o.hair,
  o.head,
  o.crop,
  o.klat,
  o.mirror ? "1" : "0",
  o.rest ? "1" : "0",
  o.lane,
  o.crown,
  o.floor,
  o.tuck,
]);
const T = JSON.parse(readFileSync(at("chuyen.json"), "utf8"));

// 3. mã một bộ: mỗi lọn lấy mẫu lại `rows` hàng theo chiều dài trục, nửa bề ngang nới `widen`
const lerp = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
function encode(keep, widen = +o.widen) {
  const ints = [];
  T.cards.forEach((rows, id) => {
    if (!keep(id)) return;
    const C = rows.map(([a, b]) => lerp(a, b, 0.5));
    const W = rows.map(([a, b]) => b.map((v, i) => ((v - a[i]) / 2) * widen));
    const s = [0];
    for (let i = 1; i < C.length; i++)
      s.push(s[i - 1] + Math.hypot(...C[i].map((v, d) => v - C[i - 1][d])));
    const L = s[s.length - 1],
      m = Math.min(+o.rows, C.length);
    ints.push(m);
    for (let k = 0; k < m; k++) {
      const want = (L * k) / (m - 1);
      let j = 0;
      while (j < C.length - 2 && s[j + 1] < want) j++;
      const f = (want - s[j]) / Math.max(1e-9, s[j + 1] - s[j]);
      for (const v of [...lerp(C[j], C[j + 1], f), ...lerp(W[j], W[j + 1], f)])
        ints.push(Math.max(-32768, Math.min(32767, Math.round(v * core.CARD_QUANT))));
    }
  });
  const buf = Buffer.alloc(ints.length * 2);
  ints.forEach((v, i) => buf.writeInt16LE(v, i * 2));
  return buf.toString("base64");
}

// 4. lưới OBJ hệ đầu (nhân SKULL3) của lọn dựng bằng `cardRings`, vỏ `plain` theo `--shell` và sọ rig
const shellSculpt = { style: "plain", part: 30, ...JSON.parse(o.shell) };
const obj = { text: "", base: 1 };
const put = (name, pts, faces) => {
  obj.text +=
    `o ${name}\n` +
    pts.map((p) => `v ${p.map((v, i) => (v * SK[i]).toFixed(5)).join(" ")}\n`).join("");
  obj.text += faces.map((f) => `f ${f.map((i) => i + obj.base).join(" ")}\n`).join("");
  obj.base += pts.length;
};
function lockObj(key, file) {
  // lọc lọn khuất trên dải gốc (chưa nới): lọn nới to che lọn khác nhiều hơn mẫu
  core.SCULPT_CARDS[key] = key.endsWith("~all")
    ? encode(() => true, 1)
    : encode(keepIds.has.bind(keepIds));
  const plain = core.SCULPT_STYLES.plain;
  const saved = plain.cards;
  plain.cards = [key, +o.thick, +o.taper, 30];
  const sets = core.cardRings(core.SculptSchema.parse({ style: "plain", part: 30 }));
  plain.cards = saved;
  obj.text = "";
  obj.base = 1;
  const tris = { n: 0 };
  sets.forEach((rings, k) => {
    const pts = [],
      faces = [],
      idx = [];
    for (const ring of rings) idx.push(ring.map((p) => pts.push(core.humanHair(p)) - 1));
    const R = idx[0].length;
    faces.push(idx[0]);
    for (let m = 0; m + 1 < idx.length; m++)
      for (let i = 0; i < R; i++)
        faces.push(
          idx[m + 1].length === 1
            ? [idx[m][i], idx[m][(i + 1) % R], idx[m + 1][0]]
            : [idx[m][i], idx[m][(i + 1) % R], idx[m + 1][(i + 1) % R], idx[m + 1][i]],
        );
    tris.n += faces.reduce((n, f) => n + f.length - 2, 0);
    put(`lock_${k}`, pts, faces);
  });
  const mesh = rig.sculptMesh(shellSculpt);
  put(
    "shell",
    mesh.shell.flat().map((p) => core.humanShell(p)),
    mesh.shell.map((_, i) => [3 * i, 3 * i + 1, 3 * i + 2]),
  );
  const NLON = 72,
    NLAT = 36,
    sk = [],
    skf = [];
  for (let j = 0; j <= NLAT; j++)
    for (let i = 0; i < NLON; i++) {
      const la = Math.PI / 2 - (Math.PI * j) / NLAT,
        lo = (2 * Math.PI * i) / NLON;
      sk.push(
        core.humanSkull([Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo)]),
      );
      if (j < NLAT)
        skf.push([
          j * NLON + i,
          j * NLON + ((i + 1) % NLON),
          (j + 1) * NLON + ((i + 1) % NLON),
          (j + 1) * NLON + i,
        ]);
    }
  put("skull", sk, skf);
  writeFileSync(file, obj.text);
  return { locks: sets.length, tris: tris.n };
}
const keepIds = new Set();
const all = lockObj(`${o.set}~all`, at("lon-tat-ca.obj"));

// 5. phần lộ của từng lọn; giữ lọn lộ quá `min`
blender("loc.py", [at("lon-tat-ca.obj"), at("lo.json")]);
const vis = JSON.parse(readFileSync(at("lo.json"), "utf8"));
for (const [k, v] of Object.entries(vis)) if (v > +o.min) keepIds.add(+k);
const kept = lockObj(`${o.set}~giu`, at("lon.obj"));
const b64 = core.SCULPT_CARDS[`${o.set}~giu`];
writeFileSync(at(`${o.set}.b64`), b64);

// 6. ảnh soi: mẫu đặt trong hệ đầu rig / lọn đã nướng
let ref = "";
for (const [name, V, F, base] of [
  ["ref_hair", T.ref.hair, T.ref.hairF, 1],
  ["ref_head", T.ref.head, T.ref.headF, 1 + T.ref.hair.length],
])
  ref +=
    `o ${name}\n` +
    V.map((p) => `v ${p.join(" ")}\n`).join("") +
    F.map((f) => `f ${f.map((i) => i + base).join(" ")}\n`).join("");
writeFileSync(at("mau.obj"), ref);
blender("xem.py", [at("xem"), at("mau.obj"), at("lon.obj")]);
const views = ["truoc", "q-phai", "nghieng", "sau", "q-trai"];
const magick = spawnSync("magick", [
  ...["(", ...views.map((v) => at(`xem_0_${v}.png`)), "+append", ")"],
  ...["(", ...views.map((v) => at(`xem_1_${v}.png`)), "+append", ")"],
  "-append",
  at("so.png"),
]);

// 7. ghi vào `SCULPT_CARDS`
if (o.write !== undefined) {
  const file = join(ROOT, "packages/rig/src/core/sculptCards.ts");
  let src = readFileSync(file, "utf8");
  const entry = new RegExp(`(  ${o.set}:\\n    ")[A-Za-z0-9+/=]*(")`);
  if (entry.test(src)) src = src.replace(entry, (_, a, b) => a + b64 + b);
  else
    src = src.replace(
      "} as const;",
      `  /** ${o.write || o.set} */\n  ${o.set}:\n    "${b64}",\n} as const;`,
    );
  writeFileSync(file, src);
  console.log(
    `ghi bộ \`${o.set}\` vào ${file}; kiểu dùng bộ: \`cards: ["${o.set}", ${o.thick}, ${o.taper}, <kinh độ ngôi của mẫu>]\` trong SCULPT_STYLES`,
  );
}

console.log(
  `nướng: ${all.locks} dải → giữ ${kept.locks} lọn (lộ > ${o.min}), khoảng ${kept.tris} tam giác lọn, ${b64.length} ký tự base64\n` +
    `  ảnh soi: ${magick.status === 0 ? at("so.png") : at("xem_*.png")} (trên: mẫu, dưới: lọn trên sọ rig)\n` +
    `  bộ mã: ${at(`${o.set}.b64`)}${existsSync(at("so.png")) ? "" : " — không có ImageMagick nên ảnh chưa ghép"}`,
);
