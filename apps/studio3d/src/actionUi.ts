// Thẻ Soạn hành động ở panel phải của Thư viện: mốc, ease, thanh kéo góc từng khớp, nướng đích thành góc, lưu.
// README.md#soạn-hành-động
import {
  ARM_CHS,
  ARM_SLOTS,
  EASES,
  HAND_SLOTS,
  HEAD_SLOTS,
  LEG_CHS,
  LEG_SLOTS,
  TORSO_SLOTS,
  armAt,
  armWritten,
  handAt,
  headAt,
  keySec,
  keysOf,
  needsBake,
  outside,
  previewHoldOf,
  reachAt,
  reachText,
  setEase,
  setHand,
  setHead,
  setKeyT,
  setLimb,
  setPreviewKeep,
  setTorso,
  torsoAt,
  type ArmCh,
  type Json,
  type LegCh,
  type Slot,
} from "./actionEdit";

export interface ActModel {
  editing: boolean;
  name: string;
  layer: "common" | "repo";
  raw?: Json;
  sel?: number;
  /** Giây đang xem của cảnh thử */
  at: number;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** Đang dựng lại cảnh thử hay đang lưu */
  busy: boolean;
  /** Dáng tay chọn được: dáng có sẵn của rig rồi thư viện `hands/` */
  poses: string[];
  /** Tay mà cổ tay đang theo ý định của món cầm (thanh xoay, gập không ăn): dòng nhắc */
  aim: Partial<Record<ArmCh, string>>;
  error?: string;
}

export interface ActHost {
  start(): void;
  /** Camera tự do tới cận thân trên người diễn */
  close(): void;
  stop(): void;
  select(i: number): void;
  /** Bản mới của JSON thô; `live` là nhịp kéo thanh: chưa ghi lịch sử, `commit` ghi một bước */
  edit(fn: (raw: Json) => Json, live?: boolean): void;
  commit(): void;
  bake(ch: ArmCh | "all"): void;
  fill(part: ArmCh | LegCh | "torso" | "head"): void;
  add(): void;
  remove(): void;
  undo(): void;
  redo(): void;
  save(): void;
  saveAs(): void;
  side(): void;
}

const ARM_NAME: Record<ArmCh, string> = { armRight: "Tay phải", armLeft: "Tay trái" };
const LEG_NAME: Record<LegCh, string> = { legRight: "Chân phải", legLeft: "Chân trái" };
const EASE_NAME: Record<string, string> = {
  linear: "đều (linear)",
  smooth: "mượt (smooth)",
  auto: "liền qua mốc (auto)",
  spring: "nảy (spring)",
  bezier: "bezier",
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & Record<string, unknown> = {},
  ...kids: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}

/** Đang kéo một thanh: thẻ không vẽ lại (vẽ lại là mất thanh đang kéo) */
let dragging = false;
/** Nhóm đang gập (theo tên nhóm), nhớ trong phiên */
const shut = new Set<string>();

export const actDragging = () => dragging;

/** Một hàng thanh kéo: nhãn, thanh, ô số; ngoài tầm thoải mái thì hàng vàng */
function slotRow(
  s: Slot,
  v: number,
  host: ActHost,
  set: (raw: Json, v: number) => Json,
  o: { disabled?: boolean; off?: { on: boolean; toggle: (on: boolean) => void } } = {},
) {
  const range = el("input", {
    type: "range",
    min: String(s.min),
    max: String(s.max),
    step: "0.5",
    value: String(v),
    disabled: !!o.disabled || o.off?.on === false,
  });
  const num = el("input", {
    type: "number",
    min: String(s.min),
    max: String(s.max),
    step: "0.5",
    value: String(v),
    disabled: !!o.disabled || o.off?.on === false,
  });
  const row = el("div", { className: "aslot" });
  const mark = (x: number) => row.classList.toggle("warn", !!outside(s, x));
  mark(v);
  range.oninput = () => {
    dragging = true;
    num.value = range.value;
    mark(Number(range.value));
    host.edit((r) => set(r, Number(range.value)), true);
  };
  range.onchange = () => {
    dragging = false;
    host.commit();
  };
  num.onchange = () => {
    const x = Number(num.value);
    if (!Number.isFinite(x)) return;
    host.edit((r) => set(r, x));
  };
  const label = el("span", {
    className: "alabel",
    title: s.ok ? `tầm thoải mái ${s.ok[0]}…${s.ok[1]}°` : "",
  });
  if (o.off) {
    const box = el("input", { type: "checkbox", checked: o.off.on, title: "Ghi thành phần này" });
    box.onchange = () => o.off!.toggle(box.checked);
    label.append(box);
  }
  label.append(s.label);
  row.append(label, range, num);
  return row;
}

/** Nhóm gập được: tiêu đề, nội dung */
function group(name: string, head: (Node | string)[], body: Node[]) {
  const d = el("details", { className: "agroup", open: !shut.has(name) });
  d.ontoggle = () => (d.open ? shut.delete(name) : shut.add(name));
  d.append(el("summary", {}, ...head), ...body);
  return d;
}

const note = (text: string, cls = "anote") => el("p", { className: cls }, text);

function armGroup(m: ActModel, k: Json, i: number, ch: ArmCh, host: ActHost) {
  const body: Node[] = [];
  const name = ARM_NAME[ch];
  if (!armWritten(k, ch)) {
    body.push(
      note(`Mốc này không ghi ${name.toLowerCase()}: tay theo mốc kề.`),
      el("button", { onclick: () => host.fill(ch) }, "Ghi dáng đang vẽ vào mốc"),
    );
    return group(name, [name, el("span", { className: "dim" }, " · không ghi")], body);
  }
  if (needsBake(k, ch)) {
    const r = reachAt(k, ch);
    const h = handAt(k, ch);
    body.push(
      note(
        [
          r && `Tay theo đích (IK): ${reachText(r)}.`,
          (h?.palm !== undefined || h?.fingers !== undefined) &&
            "Lòng tay theo ý định (palm / fingers).",
          "Chuyển sang góc để chỉnh từng khớp — dáng đang vẽ giữ nguyên.",
        ]
          .filter(Boolean)
          .join(" "),
      ),
      el(
        "button",
        { className: "accent", onclick: () => host.bake(ch) },
        "Chuyển tay này sang góc",
      ),
    );
    return group(name, [name, el("span", { className: "dim" }, " · theo đích")], body);
  }
  const a = armAt(k, ch) ?? [];
  for (const s of ARM_SLOTS)
    body.push(
      slotRow(s, Number(a[s.i] ?? 0), host, (r, v) => setLimb(r, i, ch, s.i, v), {
        disabled: !isSide(m),
      }),
    );
  const h = handAt(k, ch) ?? {};
  for (const s of HAND_SLOTS)
    body.push(slotRow(s, Number(h[s.k] ?? 0), host, (r, v) => setHand(r, i, ch, { [s.k]: v }), {}));
  // tay cầm món theo nhóm: ngón theo kiểu cầm của món (cỡ món, bản soạn của `held/`), không theo mốc
  const held = m.raw ? previewHoldOf(m.raw, ch) : undefined;
  const pose = el(
    "select",
    {
      title: "Dáng ngón",
      disabled: !!held,
      onchange: () => host.edit((r) => setHand(r, i, ch, { pose: pose.value || undefined })),
    },
    el("option", { value: "" }, "dáng nghỉ"),
    ...m.poses.map((p) => el("option", { value: p, selected: p === h.pose }, p)),
  );
  if (h.pose && !m.poses.includes(h.pose))
    pose.append(el("option", { value: h.pose, selected: true }, h.pose));
  body.push(
    el("div", { className: "aslot" }, el("span", { className: "alabel" }, "Dáng ngón"), pose),
    slotRow(
      { i: 0, label: "Độ nắm (w)", min: 0, max: 1 },
      Number(h.w ?? 1),
      host,
      (r, v) => setHand(r, i, ch, { w: Math.max(0, Math.min(1, v)) }),
      { disabled: !!held },
    ),
  );
  if (held) {
    body.push(
      note(
        `Tay đang cầm ${held.label}: ngón theo kiểu cầm của món (rig tính theo cỡ món), dáng ngón của mốc không ăn. ` +
          "Sửa ngón: chế độ Cảnh → Dáng tay → chọn bàn tay ấy → Chỉnh kiểu cầm này (ghi held/, áp cho mọi cảnh cầm món ấy).",
      ),
    );
    const box = el("input", { type: "checkbox", checked: held.keep });
    box.onchange = () => host.edit((r) => setPreviewKeep(r, ch, box.checked));
    body.push(
      el(
        "label",
        {
          className: "akeep",
          title: `keep: true ở preview.hold của tay này (${held.label}): rig không xoay cổ tay theo ý định của món`,
        },
        box,
        `Cổ tay theo mốc — tắt ý định giữ hướng của ${held.label}`,
      ),
    );
    if (held.keep)
      body.push(
        note(
          'Chỉ cảnh thử. Cảnh dùng hành động này cũng phải tắt ở lần cầm của tay ấy: chế độ Cảnh → Dáng tay → nhấp dải lần cầm → "Cổ tay theo hành động".',
        ),
      );
  }
  if (m.aim[ch]) body.push(note(m.aim[ch]!, "anote warn"));
  return group(name, [name], body);
}

const isSide = (m: ActModel) => m.raw?.authoredAt === "side";

export function renderActCard(box: HTMLElement, m: ActModel, host: ActHost) {
  if (dragging) return;
  if (!m.editing || !m.raw) {
    box.replaceChildren(
      el(
        "button",
        {
          className: "accent wide",
          onclick: () => host.start(),
          title: "Soạn từng mốc của hành động bằng thanh kéo góc khớp, lưu vào actions/",
        },
        "✎ Soạn hành động này",
      ),
    );
    return;
  }
  const raw = m.raw;
  const ks = keysOf(raw);
  const i = m.sel !== undefined && m.sel < ks.length ? m.sel : undefined;
  const top = el(
    "div",
    { className: "ahead" },
    el("b", {}, "Soạn"),
    el("span", { className: "dirty", hidden: !m.dirty, title: "Có thay đổi chưa lưu" }, "●"),
    el(
      "button",
      { onclick: () => host.undo(), disabled: !m.canUndo, title: "Hoàn tác (Ctrl+Z)" },
      "↶",
    ),
    el(
      "button",
      { onclick: () => host.redo(), disabled: !m.canRedo, title: "Làm lại (Ctrl+Shift+Z)" },
      "↷",
    ),
    el(
      "button",
      {
        className: "accent",
        onclick: () => host.save(),
        disabled: !m.dirty || m.busy,
        title: `Ghi ${m.name}.json vào actions/ của repo — file đã có thì đúng chỗ cũ (Ctrl+S)`,
      },
      "Lưu",
    ),
    el(
      "button",
      { onclick: () => host.saveAs(), disabled: m.busy, title: "Ghi thành hành động mới" },
      "Lưu thành…",
    ),
    el("button", { onclick: () => host.stop(), title: "Thôi soạn" }, "Thoát"),
  );
  const close = el(
    "button",
    { onclick: () => host.close(), title: "Camera tự do tới cận thân trên (C về camera cảnh)" },
    "Cận người",
  );
  const kids: Node[] = [top];
  if (m.layer === "common")
    kids.push(
      note("Hành động của lớp chung: Lưu ghi bản của repo, đè bản chung cùng tên.", "anote"),
    );
  if (!isSide(m))
    kids.push(
      note(
        'Hành động chưa soạn cho người 3D (`authoredAt: "side"`): người 3D bỏ qua góc tay chân.',
        "anote warn",
      ),
      el("button", { onclick: () => host.side() }, "Bật authoredAt: side"),
    );
  if (ks.some((k) => ARM_CHS.some((ch) => needsBake(k, ch))))
    kids.push(
      el(
        "button",
        {
          className: "wide",
          onclick: () => host.bake("all"),
          title: "Mọi mốc: đích (IK) và ý định lòng tay thành góc khớp, dáng giữ nguyên",
        },
        "Chuyển cả hành động sang góc",
      ),
    );
  const pick = el(
    "select",
    { className: "akeys", onchange: () => host.select(Number(pick.value)) },
    ...ks.map((k, j) =>
      el(
        "option",
        { value: String(j), selected: j === i },
        `Mốc ${j + 1} · t ${Number(k.t).toFixed(3)} · ${keySec(raw, j).toFixed(2)} s`,
      ),
    ),
  );
  if (i === undefined) pick.prepend(el("option", { value: "", selected: true }, "— chọn mốc —"));
  kids.push(
    el(
      "div",
      { className: "arow" },
      el(
        "button",
        {
          onclick: () => host.select(i === undefined ? 0 : (i - 1 + ks.length) % ks.length),
          title: "Mốc trước",
        },
        "◀",
      ),
      pick,
      el(
        "button",
        { onclick: () => host.select(i === undefined ? 0 : (i + 1) % ks.length), title: "Mốc sau" },
        "▶",
      ),
    ),
    el(
      "div",
      { className: "arow" },
      el(
        "button",
        { onclick: () => host.add(), title: "Thêm mốc ở giây đang xem, ghi đúng dáng đang vẽ" },
        "＋ Mốc ở giây đang xem",
      ),
      el(
        "button",
        {
          onclick: () => host.remove(),
          disabled: i === undefined || ks.length < 2,
          title: "Xoá mốc đang chọn",
        },
        "Xoá mốc",
      ),
      close,
    ),
  );
  if (m.error) kids.push(note(m.error, "anote err"));
  if (i === undefined) {
    kids.push(note("Chọn một mốc (◆ trên thanh tua hay ô trên) để chỉnh góc."));
    box.replaceChildren(...kids);
    return;
  }
  const k = ks[i];
  const tIn = el("input", {
    type: "number",
    min: "0",
    max: "1",
    step: "0.01",
    value: String(k.t),
    title: "Tỉ lệ chu kỳ của mốc, 0…1",
  });
  tIn.onchange = () => host.edit((r) => setKeyT(r, i, Number(tIn.value)));
  const ease = el(
    "select",
    {
      title: "Cách đi từ mốc này tới mốc sau",
      onchange: () => host.edit((r) => setEase(r, i, ease.value)),
    },
    ...EASES.map((e) =>
      el("option", { value: e, selected: e === (k.ease ?? "linear") }, EASE_NAME[e]),
    ),
  );
  kids.push(
    el(
      "div",
      { className: "arow" },
      el("span", { className: "alabel" }, "t"),
      tIn,
      el("span", { className: "alabel" }, "ease"),
      ease,
    ),
  );
  for (const ch of ARM_CHS) kids.push(armGroup(m, k, i, ch, host));
  const torso = torsoAt(k);
  kids.push(
    group(
      "Thân",
      ["Thân", ...(torso ? [] : [el("span", { className: "dim" }, " · không ghi")])],
      torso
        ? TORSO_SLOTS.map((s) =>
            slotRow(s, torso[s.i], host, (r, v) => setTorso(r, i, s.i as 0 | 1, v)),
          )
        : [el("button", { onclick: () => host.fill("torso") }, "Ghi dáng đang vẽ vào mốc")],
    ),
  );
  const head = headAt(k);
  kids.push(
    group(
      "Đầu",
      ["Đầu", ...(head ? [] : [el("span", { className: "dim" }, " · không ghi")])],
      head
        ? HEAD_SLOTS.map((s) =>
            slotRow(s, Number(head[s.i] ?? 0), host, (r, v) => setHead(r, i, s.i, v), {
              off: {
                on: head[s.i] !== null && head[s.i] !== undefined,
                toggle: (on) => host.edit((r) => setHead(r, i, s.i, on ? 0 : null)),
              },
            }),
          )
        : [el("button", { onclick: () => host.fill("head") }, "Ghi dáng đang vẽ vào mốc")],
    ),
  );
  for (const ch of LEG_CHS) {
    const a = armAt(k, ch);
    if (!a) continue;
    kids.push(
      group(
        LEG_NAME[ch],
        [LEG_NAME[ch]],
        LEG_SLOTS.map((s) =>
          slotRow(s, Number(a[s.i] ?? 0), host, (r, v) => setLimb(r, i, ch, s.i, v), {
            disabled: !isSide(m),
          }),
        ),
      ),
    );
  }
  box.replaceChildren(...kids);
}
