import { z } from "zod";
import { INK, LIMB_CURVE, RIG } from "./constants";
import {
  EYE_SHAPE_FIELDS,
  EYE_SHAPE_KINDS,
  FACE_REST,
  MOUTH_SHAPE_FIELDS,
  MOUTH_SHAPE_KINDS,
  type EyeShape,
  type MouthShape,
} from "./face";
import { DEFAULT_SHOE, SHOE_KINDS } from "./shoe";
import { HEAD_ASPECT, HEADS, heightOfStature } from "./stature";

/** Bump khi đổi hình dạng JSON nhân vật; `migrateCharacter` phải có nhánh tương ứng. */
export const CHARACTER_VERSION = 8;

/** Một socket của người 3D: `sculpt` dựng khối theo trường riêng của socket, `none` là trống */
const piece = z.object({
  src: z.enum(["none"]).default("none"),
  /** Màu dựng khối; bỏ trống thì lấy theo bảng màu */
  color: z.string().optional(),
  accent: z.string().optional(),
});

/** Nơi dồn bạc của tóc muối tiêu: `sides` thái dương, mai, gáy; `even` rải đều; `front` mảng trước trán */
export const HAIR_GREY_AT = ["sides", "even", "front"] as const;

/**
 * Bề mặt tóc dựng khối: vân sợi, sợi bạc. Bỏ trống lấy `HAIR_LOOK` (`hairLook`).
 * docs/12-trang-phuc-3d.md#bề-mặt-tóc
 */
const HAIR_LOOK_FIELDS = {
  /** Độ đậm vân sợi, `0` tắt */
  strands: z.number().min(0).max(1).optional(),
  /** Tỉ lệ sợi bạc: `0` không có, `1` gần bạc hết */
  grey: z.number().min(0).max(1).optional(),
  /** Màu sợi bạc */
  greyColor: z.string().optional(),
  /** Nơi dồn bạc */
  greyAt: z.enum(HAIR_GREY_AT).optional(),
};

/**
 * Tóc dựng khối: mảng tóc là một vỏ ôm sọ đơn vị, chân tóc là vĩ độ theo kinh độ, độ.
 * Kinh độ 0 là giữa mặt, dương về `+x`. docs/12-trang-phuc-3d.md#tóc-dựng-khối
 */
/** Kiểu tóc dựng khối: bảng gai và răng cưa mái hard code theo kiểu ở `SCULPT_STYLES` */
export const SCULPT_STYLE_NAMES = [
  "plain",
  "neat",
  "spiky",
  "round",
  "center",
  "bob",
  "shoulder",
  "slick",
  "curly",
  "bald",
  "pony",
  "ponyCenter",
  "bun",
  "messy",
  "afro",
  "buzz",
  "crop",
  "quiff",
  "anime",
  "curtainBob",
  "layered",
  "centerBob",
] as const;

/** Bên có tóc con rủ quanh mặt: `both` hai bên, `right` bên phải người (`−x`), `left` bên trái */
export const WISP_SIDES = ["both", "right", "left"] as const;

export const SculptSchema = z.object({
  /**
   * `plain` vỏ trơn; `neat` rẽ rãnh ngôi, lọn dẹt chải sang mái; `spiky` mọc gai theo bảng của kiểu;
   * `round` mái bằng; `center` ngôi giữa; `bob` đuôi cụp; `shoulder` ngang vai gợn sóng; `slick` vuốt ngược;
   * `curly` xoăn búp; `bald` hói đỉnh, chỉ còn vành tóc hai bên và sau gáy; `pony` đuôi ngựa; `ponyCenter` đuôi ngựa ngôi giữa, mái ngắn rẽ hai bên; `bun`
   * búi; `messy` ngắn xù, đuôi so le; `afro` xoăn bồng ôm cả đầu; `buzz` đầu đinh sát da; `crop` tròn ngắn mái bằng có lọn xoáy;
   * `quiff` mái dựng cao vuốt ngược; `anime` lọn dẹt nhọn chảy từ xoáy, mái rủ, mai và gáy hất ra; `curtainBob` bob mái rèm
   * rẽ hai bên, mảng rủ lệch, đuôi hất ra; `layered` nhiều lớp lọn dẹt nướng từ lưới mẫu, ngôi lệch mái rẽ cong;
   * `centerBob` bob ngang cằm ngôi giữa, hai mảng mái dài ôm má, đuôi và gáy so le nhọn
   */
  style: z.enum(SCULPT_STYLE_NAMES).default("plain"),
  /** Vĩ độ chân tóc giữa trán */
  front: z.number().default(42),
  /** Vĩ độ chân tóc ở gáy */
  nape: z.number().default(-22),
  /** Vĩ độ chân tóc vòng trên tai */
  ear: z.number().default(16),
  /** Vĩ độ mút tóc mai trước tai */
  sideburn: z.number().default(0),
  /** Kinh độ đường ngôi; mái hất về phía đối diện */
  part: z.number().default(35),
  /** Mái rủ xuống trán bấy nhiêu độ, sâu nhất ở giữa ngôi và thái dương bên kia */
  fringe: z.number().default(15),
  /** Độ phồng ở đỉnh, lần bán kính sọ */
  volume: z.number().default(0.07),
  /** Mái lệch rủ xuống dưới chân tóc bấy nhiêu độ ở chỗ sâu nhất; `0` là không có */
  bang: z.number().default(0),
  /** Kinh độ chỗ mái lệch rủ sâu nhất; mép mái chéo từ đường ngôi tới đây */
  bangTo: z.number().default(-50),
  /** Bề dày mép mái lệch, lần bán kính sọ */
  bangThick: z.number().default(0.1),
  /** Đuôi tóc rủ tới bấy nhiêu lần bán kính dưới tâm đầu theo trọng lực; `0` là tóc không rủ */
  length: z.number().default(0),
  /** Hệ số nhân chiều dài gai và lọn vuốt; `1` đúng bảng, `0` tắt cả hai */
  spike: z.number().default(1),
  /** Kiểu hói: vĩ độ mép trên vành tóc ở hai bên */
  crownSide: z.number().default(22),
  /** Kiểu hói: vĩ độ mép trên vành tóc sau gáy */
  crownBack: z.number().default(32),
  /** Kiểu hói: kinh độ mũi trước của vành tóc, tính từ giữa mặt; trước đó trọc */
  crownFrom: z.number().default(80),
  /** Kiểu hói: vành mở hết bề cao sau bấy nhiêu độ kinh tính từ mũi */
  crownEase: z.number().default(12),
  /** Đuôi ngựa, búi: vĩ độ chỗ buộc sau gáy */
  tie: z.number().default(55),
  /** Đuôi ngựa: đuôi rủ tới bấy nhiêu lần bán kính sọ dưới chỗ buộc, theo trọng lực */
  tail: z.number().default(1.3),
  /** Đuôi ngựa, búi: kinh độ chỗ buộc; `180` giữa gáy */
  tieLon: z.number().default(180),
  /** Đuôi ngựa, búi: hệ số nhân bán kính búi và bề ngang đuôi */
  knotSize: z.number().default(1),
  /** Số lọn vểnh trên đỉnh đầu; `0` là không có */
  ahoge: z.number().int().min(0).default(0),
  /** Lọn vểnh: dài bấy nhiêu lần bán kính sọ */
  ahogeLength: z.number().default(0.5),
  /** Lọn vểnh: hướng cong trên mặt sọ, độ; `0` ra trước mặt, `90` về `+x`, `180` ra sau */
  ahogeHeading: z.number().default(0),
  /** Lọn vểnh: ngọn ngả khỏi phương dựng đứng bấy nhiêu độ; `90` nằm ngang, hơn nữa thì cụp xuống */
  ahogeBend: z.number().default(120),
  /** Chân tóc hai bên trán lùi lên bấy nhiêu độ (hói chữ M); `0` là không */
  recede: z.number().default(0),
  /** Kinh độ chỗ chân tóc lùi sâu nhất, hai bên đối xứng */
  recedeAt: z.number().default(40),
  /** Màu phụ `pieces.hair.accent`: phủ từ chân tóc lên bấy nhiêu phần chiều cao vỏ */
  accentTo: z.number().default(0.45),
  /** Màu phụ: từ kinh độ này ra sau gáy, hai bên đối xứng */
  accentFrom: z.number().default(70),
  /** Số lọn tóc con rủ quanh mặt mỗi bên; `0` là không có. docs/12-trang-phuc-3d.md#tóc-con-quanh-mặt */
  wisps: z.number().int().min(0).max(5).default(0),
  /** Tóc con: bên nào */
  wispSide: z.enum(WISP_SIDES).default("both"),
  /** Tóc con: kinh độ chân lọn trước nhất, độ từ giữa mặt; lọn sau lùi dần về tai */
  wispAt: z.number().min(20).max(85).default(72),
  /** Tóc con: ngọn rủ tới bấy nhiêu lần bán kính dưới tâm đầu */
  wispLength: z.number().min(0).max(1.4).default(0.8),
  /** Tóc con: ngọn cong vào má, `0` rủ thẳng, `1` cong nhiều */
  wispCurl: z.number().min(0).max(1).default(0.4),
  /** Tóc con: nửa bề rộng chân lọn, lần bán kính sọ */
  wispWidth: z.number().min(0.02).max(0.2).default(0.06),
  /** Lọn nướng (`layered`, `curtainBob`, `centerBob`): phần đuôi dưới tai dài bấy nhiêu lần bản nướng; `1` đúng bản nướng */
  cardLength: z.number().min(0.2).max(2.5).default(1),
  /** Lọn nướng: bề ngang (và bề dày) mỗi lọn bấy nhiêu lần bản nướng */
  cardWidth: z.number().min(0.3).max(2).default(1),
  /** Lọn nướng: giữ bấy nhiêu phần số lọn, bỏ cố định theo số thứ tự lọn; `1` giữ hết */
  cardKeep: z.number().min(0).max(1).default(1),
  /** Lọn nướng: lọn mái (ngọn nằm trên trán) dài bấy nhiêu lần bản nướng, cắt từ ngọn; `1` đúng bản nướng */
  cardFringe: z.number().min(0.2).max(1).default(1),
  /** Lọn nướng: bề ngang riêng lọn mái, nhân thêm vào `cardWidth`, không đổi bề dày và chân lọn; trên `1` thì lọn đè nhau, bớt khe hở trán */
  cardFringeWidth: z.number().min(0.3).max(2.5).default(1),
});

/**
 * Kính dựng khối: hai mắt kính, cầu và càng dựng quanh hai mắt trên sọ đơn vị, quay theo mặt.
 * Số đo theo bán kính sọ. docs/12-trang-phuc-3d.md#kính-dựng-khối
 */
export const GLASSES_SHAPES = ["round", "rect"] as const;

export const GlassesSchema = z.object({
  /** `round` mắt tròn, `rect` chữ nhật bo góc */
  shape: z.enum(GLASSES_SHAPES).default("round"),
  /** Kính râm: mắt kính tô `color`, gọng vẽ màu nét */
  tint: z.boolean().default(false),
  /** Nửa chiều cao mắt kính */
  size: z.number().default(0.19),
  /** Tâm mắt kính xa trục giữa mặt hơn tâm mắt bấy nhiêu */
  spread: z.number().default(0.03),
  /** Tâm mắt kính cao hơn tâm mắt bấy nhiêu */
  rise: z.number().default(0),
  /** Mặt kính đứng trước mắt bấy nhiêu */
  stand: z.number().default(0.12),
  /** Bề dày gọng, phần nét viền */
  thick: z.number().default(0.34),
});

/**
 * Mũ dựng khối của người 3D: ôm sọ và vỏ tóc dưới nó, quay theo đầu. Góc theo độ, dài theo bán kính sọ.
 * docs/12-trang-phuc-3d.md#mũ-dựng-khối
 */
export const HAT_SHAPES = ["drum", "peaked", "brimmed"] as const;
export type HatShape = (typeof HAT_SHAPES)[number];

export const HatSchema = z.object({
  /** `drum` trụ thấp hở đáy, đỉnh phẳng bo mép; `peaked` mũ kê-pi: băng quanh chân, chóp loe đỉnh phẳng, lưỡi trai, quai, huy hiệu; `brimmed` chóp tròn và vành tròn quanh chóp */
  shape: z.enum(HAT_SHAPES).default("drum"),
  /** Vĩ độ miệng mũ ở giữa trán; bỏ trống theo `HAT_SHAPE_DEFAULTS` của dáng */
  front: z.number().optional(),
  /** Vĩ độ miệng mũ ở gáy */
  back: z.number().optional(),
  /** Thân mũ cao bấy nhiêu tính từ miệng; thấp hơn tóc dưới nó thì nâng cho trùm hết */
  height: z.number().optional(),
  /** Khoảng hở giữa thân mũ và vỏ tóc (hay sọ); âm là ôm chặt hơn */
  ease: z.number().default(0.03),
  /** Bán kính bo mép đỉnh */
  round: z.number().optional(),
  /** `drum`, `brimmed`: miệng mũ nở ra bấy nhiêu phần bán kính thân; `peaked`: chóp nở rộng hơn băng bấy nhiêu phần ở đỉnh */
  flare: z.number().optional(),
  /** Nếp gấp ngang: các độ cao, phần chiều cao thân */
  folds: z.array(z.number()).optional(),
  /** `peaked`: băng quanh chân mũ; `brimmed`: dải băng quanh chân chóp, `0` là không có. Cao bấy nhiêu tính từ miệng */
  band: z.number().optional(),
  /** Màu băng, cũng là màu đế huy hiệu của `peaked` */
  bandColor: z.string().default("#16171b"),
  /** `peaked`: lưỡi trai chìa ra trước miệng mũ bấy nhiêu ở giữa trán; `brimmed`: vành chìa ra quanh miệng mũ bấy nhiêu; `0` là không có */
  brim: z.number().optional(),
  /** `peaked`: lưỡi trai chúc xuống bấy nhiêu độ so với miệng mũ; `brimmed`: mép vành cụp xuống bấy nhiêu độ, cong dần từ chân vành; âm là vành vểnh lên */
  droop: z.number().optional(),
  /** Màu lưỡi trai, vành; bỏ trống theo dáng: `peaked` đen, `brimmed` màu thân */
  brimColor: z.string().optional(),
  /** `peaked`: bản dây quai ngang trán trên lưỡi trai; `0` là không có */
  strap: z.number().default(0.055),
  strapColor: z.string().default("#222327"),
  /** `peaked`: bán kính huy hiệu trên trán, chỗ chóp gặp băng; `0` là không có */
  badge: z.number().default(0.13),
  /** `peaked`: màu huy hiệu và hai nút ở đầu dây quai */
  badgeColor: z.string().default("#d8aa3c"),
  /** Mũ ép tóc `0..1`: `0` thân nâng cho trùm hết tóc dưới nó, `1` thân giữ `height` và tóc trên miệng mũ ép xuống dưới đỉnh; bỏ trống theo dáng */
  press: z.number().min(0).max(1).optional(),
  /** Vân rơm: các vòng thân và vành xen kẽ tối đi bấy nhiêu phần (`0..1`); `0` là trơn */
  straw: z.number().min(0).max(1).default(0),
});

/** Số đo theo dáng mũ khi JSON bỏ trống. docs/12-trang-phuc-3d.md#mũ-dựng-khối */
export const HAT_SHAPE_DEFAULTS: Record<
  HatShape,
  {
    front: number;
    back: number;
    height: number;
    round: number;
    flare: number;
    folds: number[];
    band: number;
    brim: number;
    droop: number;
    press: number;
  }
> = {
  drum: {
    front: 32,
    back: 18,
    height: 0.62,
    round: 0.12,
    flare: 0,
    folds: [0.32],
    band: 0,
    brim: 0,
    droop: 0,
    press: 0,
  },
  peaked: {
    front: 24,
    back: 14,
    height: 0.66,
    round: 0.05,
    flare: 0.24,
    folds: [],
    band: 0.24,
    brim: 0.5,
    droop: 24,
    press: 0,
  },
  brimmed: {
    front: 26,
    back: 12,
    height: 0.5,
    round: 0.22,
    flare: 0.06,
    folds: [],
    band: 0,
    brim: 0.62,
    droop: 16,
    press: 1,
  },
};

/**
 * Trâm cài búi: que mảnh xuyên qua khối buộc của tóc dựng khối (búi, đuôi ngựa), một hạt ở đầu que.
 * docs/12-trang-phuc-3d.md#trâm-cài-búi
 */
export const PinSchema = z.object({
  /** Hướng đầu có hạt trên mặt búi, độ: `0` ngang về `+x`, `90` thẳng lên, `180` ngang về `−x` */
  angle: z.number().default(40),
  /** Đầu có hạt chếch ra khỏi mặt búi bấy nhiêu độ */
  lean: z.number().default(15),
  /** Dài cả que, lần bán kính sọ */
  length: z.number().default(0.95),
  /** Phần que nằm phía hạt, tính từ chỗ xuyên */
  reach: z.number().default(0.6),
  /** Bán kính que */
  thick: z.number().default(0.02),
  /** Bán kính hạt */
  bead: z.number().default(0.065),
});

/**
 * Băng đô của người 3D (`pieces.headAcc.headband`): bản cong vắt qua đỉnh từ trên tai bên này sang bên kia, nằm trên mặt
 * tóc. Dài theo bán kính sọ. docs/12-trang-phuc-3d.md#băng-đô
 */
export const HeadbandSchema = z.object({
  /** Màu băng */
  color: z.string().default("#e0607e"),
  /** Bề ngang bản */
  width: z.number().positive().default(0.14),
  /** Độ dày bản */
  thick: z.number().positive().default(0.05),
  /** Mặt băng nghiêng ra sau bấy nhiêu độ so với mặt đứng qua hai tai; âm là tiến ra trước, về phía chân mái */
  at: z.number().min(-60).max(60).default(-20),
});

/** Mốc thân của đồ giắt, kẹp trên áo (`pieces.torsoAcc.clips[].at`). docs/12-trang-phuc-3d.md#đồ-giắt-trên-áo */
export const CLIP_MOUNTS = ["obi", "apron", "belt", "chest", "flap"] as const;

/** Ăng-ten trên đỉnh đồ giắt: que cao su đầu tròn. docs/12-trang-phuc-3d.md#đồ-giắt-trên-áo */
export const ClipAntennaSchema = z.object({
  /** Lệch khỏi giữa đỉnh bấy nhiêu px về `+x` (bên trái người mặc) */
  x: z.number().default(-3.6),
  /** Cao khỏi đỉnh bấy nhiêu px */
  height: z.number().positive().default(7),
  radius: z.number().positive().default(1.3),
  color: z.string().default("#332721"),
});

/** Đèn trên mặt trước đồ giắt: chấm tròn nổi. docs/12-trang-phuc-3d.md#đồ-giắt-trên-áo */
export const ClipLightSchema = z.object({
  /** Lệch khỏi giữa bấy nhiêu px về `+x` */
  x: z.number().default(0),
  /** Tâm đèn cách đỉnh bấy nhiêu px */
  down: z.number().default(3.6),
  /** Đường kính, px */
  size: z.number().positive().default(2.3),
  color: z.string().default("#837765"),
  /** Tự sáng: không nhận bóng, không đổ bóng (đèn đang bật) */
  glow: z.boolean().default(false),
});

/** Mic kẹp ở cuối dây. docs/12-trang-phuc-3d.md#đồ-giắt-trên-áo */
export const ClipMicSchema = z.object({
  /** Dài dọc thân mic, px */
  size: z.number().positive().default(4.6),
  width: z.number().positive().default(2.8),
  color: z.string().default("#332721"),
});

/** Dây xoắn từ đỉnh đồ giắt lên mic kẹp ở mép cổ áo cùng bên. docs/12-trang-phuc-3d.md#đồ-giắt-trên-áo */
export const ClipCordSchema = z.object({
  /** Chân dây lệch khỏi giữa đỉnh bấy nhiêu px về `+x` */
  x: z.number().default(3.4),
  /** Mic thấp hơn đỉnh viền cổ bấy nhiêu px dọc mép cổ áo, nhân `rig.height` */
  drop: z.number().default(30),
  /** Mic lệch khỏi mép cổ áo bấy nhiêu px ra phía vai */
  out: z.number().default(0),
  /** Bề dày dây, px */
  width: z.number().positive().default(1.5),
  /** Dây xoắn lò xo; `false` là ống trơn */
  coil: z.boolean().default(true),
  color: z.string().default("#332721"),
  mic: ClipMicSchema.prefault({}),
});

/** Bao đựng bọc phần dưới mốc của đồ giắt (bao nylon đeo thắt lưng). docs/12-trang-phuc-3d.md#đồ-giắt-trên-áo */
export const ClipPouchSchema = z.object({
  color: z.string().default("#2F2A2C"),
  /** Màu viền miệng bao; bỏ trống là màu bao */
  rim: z.string().optional(),
  /** Bao rộng hơn thân đồ bấy nhiêu px mỗi phía */
  grow: z.number().min(0).default(1.2),
});

/**
 * Đồ giắt, kẹp trên áo của người 3D (`pieces.torsoAcc.clips[]`): khối hộp bo góc có bề dày (bộ đàm, camera đeo ngực, huy
 * hiệu, bút cài, thẻ) đặt theo mốc thân, chồng lên thân áo đang mặc. Khối hộp số đo cỡ thật, px (250 px = 1 m).
 * docs/12-trang-phuc-3d.md#đồ-giắt-trên-áo
 */
export const ClipSchema = z.object({
  /**
   * Mốc thân: `obi` mép trên đai (áo `wrap` có `obi`), `apron` mép trên dây cạp tạp dề, `belt` cạp quần (cạp váy), `chest`
   * ngang ngực, `flap` mép vạt áo khoác mở ngang cạp quần. Áo không có đai, tạp dề thì `obi`, `apron` về `belt`
   */
  at: z.enum(CLIP_MOUNTS).default("obi"),
  /** Tâm lệch khỏi giữa thân bấy nhiêu px về `+x` (bên trái người mặc); `flap` đo từ mép vạt ra ngoài, dấu chọn vạt */
  x: z.number().default(12),
  /** Mốc dời lên bấy nhiêu px, nhân `rig.height` */
  y: z.number().default(0),
  /** Phần thân dưới mốc, px: đai, dây cạp che (ép sau mặt ngoài của nó), bao bọc; mốc khác thì lộ */
  sink: z.number().min(0).default(15),
  /** Mặt lưng nổi khỏi mặt áo bấy nhiêu px */
  lift: z.number().default(0.4),
  /** Nghiêng trong mặt áo bấy nhiêu độ, dương là đỉnh ngả về `+x` */
  tilt: z.number().default(0),
  /** Bề ngang, cao, dày của thân, px */
  width: z.number().positive().default(13.75),
  height: z.number().positive().default(22.5),
  depth: z.number().positive().default(6.25),
  /** Bán kính bo bốn góc nhìn từ trước, px */
  round: z.number().min(0).default(3),
  color: z.string().default("#473B43"),
  antenna: ClipAntennaSchema.optional(),
  light: ClipLightSchema.optional(),
  cord: ClipCordSchema.optional(),
  pouch: ClipPouchSchema.optional(),
});

/**
 * Thân áo dựng khối: áo là các đặc điểm trên một khối thân lồi, chiếu theo góc nhìn. Số đo bằng
 * px; trường bỏ trống lấy số của kiểu ở `GARMENT_STYLES`. docs/12-trang-phuc-3d.md#thân-áo-dựng-khối
 */
export const GARMENT_STYLE_NAMES = [
  "bare",
  "tshirt",
  "shirt",
  "polo",
  "sweater",
  "suit",
  "hoodie",
  "blouse",
  "blazer",
  "cardigan",
  "jumper",
  "bomber",
  "bowShirt",
  "squareNeck",
  "wrap",
] as const;

export const OBI_KNOTS = ["none", "taiko", "kai", "bunko"] as const;

/** Đai ngang thân áo cổ chéo. docs/12-trang-phuc-3d.md#áo-cổ-chéo */
export const ObiSchema = z.object({
  /** Bỏ trống là màu nhấn `torso.accent` */
  color: z.string().optional(),
  /** Tâm đai cao hơn hông bấy nhiêu px, nhân `rig.height` */
  y: z.number().default(52),
  /** Bản rộng, nhân `rig.height` */
  width: z.number().default(30),
  /** Đai nổi khỏi thân áo bấy nhiêu px */
  lift: z.number().default(4),
  /** Dây buộc đai quanh giữa bản đai dày bấy nhiêu px; `0` là không có */
  cord: z.number().default(0),
  /** Bỏ trống là màu đai */
  cordColor: z.string().optional(),
  /** Khoá đai trên dây trước bụng rộng bấy nhiêu px; `0` là không có */
  clasp: z.number().default(0),
  claspColor: z.string().optional(),
  /** Nút sau lưng: `taiko` khối hộp dẹt, `kai` nút dẹt nhỏ chếch lệch một bên, `bunko` nơ hai cánh */
  knot: z.enum(OBI_KNOTS).default("none"),
  knotColor: z.string().optional(),
  /** Tâm nút lệch khỏi giữa lưng bấy nhiêu px về `+x` (bên trái người mặc); bỏ trống là `0`, `kai` thì lệch sẵn */
  knotX: z.number().optional(),
});

/** Hai vạt mở của áo khoác kiểu `wrap`. docs/12-trang-phuc-3d.md#áo-khoác-vạt-mở */
export const OpenSchema = z.object({
  /** Khe giữa hai mép vạt chỗ buông thẳng rộng bấy nhiêu px */
  gap: z.number().default(12),
  /** Áo trong cổ chéo: hai mép cổ áo trong giao nhau thấp hơn chỗ viền cổ chạm mặt vát bấy nhiêu px; `0` là áo trong cổ tròn */
  cross: z.number().default(0),
  /** Áo trong sơ vin: cạp cao hơn hông bấy nhiêu px, nhân `rig.height`; dưới cạp khe lộ váy hay quần. Bỏ trống là áo trong tới gấu */
  waist: z.number().optional(),
  /** Dây buộc trước ngực dày bấy nhiêu px; `0` là không có */
  tie: z.number().default(0),
  /** Dây buộc cao hơn hông bấy nhiêu px, nhân `rig.height` */
  tieY: z.number().default(80),
  tieColor: z.string().default("#f6efe4"),
});

export const PRINT_FONTS = ["serif", "sans"] as const;

/** Chữ dọc trên dải cổ. docs/12-trang-phuc-3d.md#chữ-trên-dải-cổ */
export const LettersSchema = z.object({
  /** Chuỗi chữ trên dải cổ bên trái người mặc (`+x`) */
  left: z.string().default(""),
  /** Bên phải người mặc; áo cổ chéo khép thì bỏ qua (dải ấy khuất dưới vạt trên) */
  right: z.string().default(""),
  color: z.string().default("#ffffff"),
  /** Cỡ chữ, px; bỏ trống là `0.8` bản dải cổ */
  size: z.number().optional(),
  /** Tâm chuỗi chữ cao hơn hông bấy nhiêu px, nhân `rig.height` */
  y: z.number().default(66),
  font: z.enum(PRINT_FONTS).default("serif"),
});

/** Cổ chéo, dải cổ và đai của kiểu `wrap`. docs/12-trang-phuc-3d.md#áo-cổ-chéo */
export const WrapSchema = z.object({
  /** Mép vạt trên chạy xuống gấu lệch sang bên phải người mặc nhiều nhất bấy nhiêu px */
  overlap: z.number().default(22),
  /** Dải cổ rộng bấy nhiêu px dọc mép vạt và quanh gáy */
  band: z.number().default(6),
  /** Bỏ trống là màu áo */
  bandColor: z.string().optional(),
  /** Cổ lót lộ một dải bấy nhiêu px phía trong dải cổ; `0` là không có */
  under: z.number().default(0),
  underColor: z.string().default("#f6efe4"),
  /** Bỏ trống là không đai */
  obi: ObiSchema.optional(),
  /** Có thì hai vạt không chéo nhau mà buông thẳng chừa khe giữa: áo khoác 法被, 羽織 */
  open: OpenSchema.optional(),
  letters: LettersSchema.optional(),
});

export const PRINT_SHAPE_NAMES = ["maple", "circle", "ring", "diamond"] as const;

/** Hình in trên thân áo dựng khối: chữ, hình có tên hay path SVG. docs/12-trang-phuc-3d.md#hình-in-trên-áo */
export const PrintSchema = z.object({
  side: z.enum(["back", "front"]).default("back"),
  /** Tâm lệch khỏi giữa thân bấy nhiêu px về `+x` (bên trái người mặc) */
  x: z.number().default(0),
  /** Tâm cao hơn hông bấy nhiêu px, nhân `rig.height` */
  y: z.number().default(72),
  /** Cạnh hình vuông của hình, hay cỡ một chữ, px */
  size: z.number().default(40),
  color: z.string().default("#fff8ec"),
  /** Chữ in; có thì bỏ qua `path` và `shape` */
  text: z.string().optional(),
  font: z.enum(PRINT_FONTS).default("serif"),
  /** Chữ xếp dọc từ trên xuống; `false` là một dòng ngang */
  vertical: z.boolean().default(true),
  /** Path SVG trong hộp `0…100` (`y` xuống), tô theo luật evenodd; có thì bỏ qua `shape` */
  path: z.string().optional(),
  shape: z.enum(PRINT_SHAPE_NAMES).default("circle"),
  /** Xoay theo chiều kim đồng hồ khi nhìn thẳng vào hình, độ */
  rotate: z.number().default(0),
});

/** Thẻ tên dán ngực thân áo dựng khối. docs/12-trang-phuc-3d.md#thẻ-tên */
export const BadgeSchema = z.object({
  /** Tâm lệch khỏi giữa ngực bấy nhiêu px về `+x` (ngực trái người mặc) */
  x: z.number().default(19),
  /** Tâm cao hơn hông bấy nhiêu px, nhân `rig.height` */
  y: z.number().default(86),
  width: z.number().default(12),
  height: z.number().default(6),
  round: z.number().default(1.2),
  /** Thẻ nổi khỏi mặt khối bấy nhiêu px; dán lên dải cổ thì nâng quá độ nổi của dải */
  lift: z.number().default(0.8),
  color: z.string().default("#fff8ec"),
  /** Màu viền in quanh mép mặt thẻ */
  edge: z.string().default("#3a2a22"),
  text: z.string().default(""),
  textColor: z.string().default("#1c1c1e"),
  /** Dấu lá non 若葉マーク ở đầu trái mặt thẻ */
  wakaba: z.boolean().default(false),
});

/** Màu tô trên thân áo dựng khối: màu áo, màu nét, màu nhấn, màu da hay một mã màu */
export const MarkFillSchema = z.union([
  z.enum(["color", "line", "accent", "skin"]),
  z
    .string()
    .regex(
      /^#[0-9a-fA-F]{3,8}$/,
      "màu tô là color, line, accent, skin hay mã màu #rrggbb",
    ) as unknown as z.ZodType<`#${string}`>,
]);

export const PATTERN_KINDS = ["stripes", "check", "dots"] as const;

/** Hoạ tiết lặp trên một mảng áo. docs/12-trang-phuc-3d.md#mảng-áo-và-hoạ-tiết */
export const PatternSchema = z.object({
  /** `stripes` sọc, `check` kẻ ô (sọc hai chiều vuông góc), `dots` chấm bi */
  kind: z.enum(PATTERN_KINDS).default("stripes"),
  color: MarkFillSchema.default("#ffffff"),
  /** Bề rộng sọc, hay đường kính chấm, px */
  width: z.number().positive().default(6),
  /** Khoảng trống giữa hai sọc, hai chấm, px */
  gap: z.number().min(0).default(6),
  /** `0` sọc ngang, `90` sọc dọc; dương là đầu phải của sọc ngóc lên khi nhìn thẳng, độ */
  angle: z.number().default(0),
  /** Dời cả hoạ tiết theo pháp tuyến của sọc bấy nhiêu px */
  offset: z.number().default(0),
  /** Kẻ ô: màu ô hai sọc chéo nhau; bỏ trống là `color` */
  cross: MarkFillSchema.optional(),
});

export const PANEL_SIDES = ["front", "back", "both", "around"] as const;

/** Mảng màu kín trên thân áo dựng khối, có viền và hoạ tiết tuỳ chọn. docs/12-trang-phuc-3d.md#mảng-áo-và-hoạ-tiết */
export const PanelSchema = z.object({
  /** Màu nền của mảng; bỏ trống là không tô, chỉ hoạ tiết và viền */
  fill: MarkFillSchema.optional(),
  /** `front` mặt trước, `back` mặt sau, `both` cả hai (cùng `pts`), `around` quanh khối: `x` của `pts` là kinh độ, độ */
  side: z.enum(PANEL_SIDES).default("front"),
  /** Đỉnh polygon `[x, y]`: `x` px cách trục về `+x` (bên trái người mặc), `y` theo `from`; bỏ trống cùng `path` là cả thân */
  pts: z
    .array(z.tuple([z.number(), z.number()]))
    .min(3)
    .optional(),
  /** Path SVG trong hộp `0…100` (`y` xuống) chiếu lên mặt khối như `prints`, tâm `x`, `y`; có thì bỏ qua `pts` */
  path: z
    .string()
    .regex(/^[\sMLHVCQZmlhvcqz\d.,eE+-]*$/, "path chỉ nhận lệnh M L H V C Q Z")
    .optional(),
  x: z.number().default(0),
  y: z.number().default(0),
  size: z.number().positive().default(40),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  rotate: z.number().default(0),
  /** `y` đo từ đâu: `hip` cao hơn hông bấy nhiêu px nhân `rig.height`, `neck` thấp hơn chỗ viền cổ chạm mặt vát bấy nhiêu px */
  from: z.enum(["hip", "neck"]).default("hip"),
  /** Thêm bản lật qua trục giữa: một mảng cho cả hai bên người */
  mirror: z.boolean().default(false),
  /** `neck` chỉ giữ phần trong miệng cổ (trên viền cổ), `body` chỉ giữ phần dưới viền cổ */
  clip: z.enum(["none", "neck", "body"]).default("none"),
  /** Nét viền, lần nét thân; `0` là không viền. Viền không chạy dọc mép khối (mép trên, gấu, sườn của mặt trước/sau) */
  line: z.number().min(0).default(0),
  pattern: PatternSchema.optional(),
  /** `under` dưới đặc điểm của kiểu (áo trong, cà vạt), `over` trên */
  layer: z.enum(["under", "over"]).default("over"),
});

/** Cà vạt trong miệng cổ chữ V, cắt theo chữ V như luồn dưới vạt */
export const TieSchema = z.object({
  /** Bỏ trống là màu nét */
  color: MarkFillSchema.optional(),
  /** Nhân bề ngang */
  width: z.number().positive().default(1),
  /** Mũi cà vạt thấp hơn chỗ viền cổ chạm mặt vát bấy nhiêu px; phần dưới đáy chữ V khuất dưới vạt */
  length: z.number().default(102),
  /** Nét viền, lần nét thân */
  line: z.number().min(0).default(0),
});

export const FABRIC_KINDS = ["floral", "cable", "rib"] as const;

/**
 * Vân vải người 3D vẽ bằng shader trên mặt vải (thân áo, tay áo cùng màu, áo trong, váy): hoa nhí, thừng vặn, gân dọc. Bám
 * bề mặt, nhận cùng dải sáng tối; nhỏ dưới vài điểm ảnh thì nhạt về màu trung bình. docs/12-trang-phuc-3d.md#vân-vải
 */
export const FabricSchema = z.object({
  /** `floral` hoa nhí rải ngẫu nhiên, `cable` dải thừng vặn dọc thân, `rib` gân dọc */
  kind: z.enum(FABRIC_KINDS),
  /** `floral`: màu hoa; `cable`, `rib` sáng tối theo màu vải, bỏ qua */
  color: z.string().default("#f3dcd4"),
  /** `floral`: màu lá, nhuỵ; bỏ trống là màu hoa pha nửa về màu vải */
  color2: z.string().optional(),
  /** `floral`: cạnh ô một bông (mặc định 6); `cable`: bề ngang một dải thừng (8); `rib`: khoảng cách hai gân (3); px */
  size: z.number().positive().optional(),
  /** `floral`: phần ô có hoa, `0..1` */
  density: z.number().min(0).max(1).default(0.7),
  /** `cable`, `rib`: độ đậm sáng tối của vân, `0..1` */
  strength: z.number().min(0).max(1).default(0.3),
  /** `cable`: tâm từng dải thừng cách đường giữa bấy nhiêu px dọc mặt vải, lật qua trục, cả trước và sau */
  cables: z.array(z.number().min(0)).default([20, 33]),
  /** `cable`: một vòng vặn dài bấy nhiêu px; bỏ trống là `1.6 · size` */
  twist: z.number().positive().optional(),
  /** `cable`: gân dọc giữa các dải thừng, khoảng cách px; `0` là không có */
  rib: z.number().min(0).default(0),
  /** Tay áo cùng màu thân cũng mang vân; `false` chỉ thân */
  sleeve: z.boolean().default(true),
});

/** Áo trong lộ ở miệng cổ chữ V của `blazer`, `cardigan`, `jumper`, `suit`, cổ sơ mi dưới `sweater`. docs/12-trang-phuc-3d.md#áo-trong-và-cà-vạt */
export const InnerSchema = z.object({
  /** Màu áo trong; bỏ trống là `accent` (blazer, cardigan, jumper) hay không có (suit) */
  color: MarkFillSchema.optional(),
  /** Nét viền áo trong, lần nét thân */
  line: z.number().min(0).default(0),
  /** Cà vạt; `false` bỏ cà vạt của `suit` */
  tie: z.union([z.literal(false), TieSchema]).optional(),
  /** Cổ sơ mi nổi khối ôm chân cổ, hai lá cổ nhọn luồn dưới ve (`sweater`: trên bo cổ); nút cà vạt giữa hai mũi cổ. Chỉ người 3D */
  collar: z.boolean().optional(),
  /** Vân vải của áo trong (cả áo trong của áo khoác vạt mở); chỉ người 3D */
  fabric: FabricSchema.optional(),
});

/** Khăn vắt vai của người 3D (`pieces.neck.drape`): dải phẳng vắt qua một vai, khối cứng bám thân. docs/12-trang-phuc-3d.md#khăn-vắt-vai */
export const DrapeSchema = z.object({
  /** Vai vắt khăn: `left` vai trái người mặc (`+x` hệ thân), `right` vai phải */
  side: z.enum(["left", "right"]).default("left"),
  /** Bản rộng, px */
  width: z.number().default(16),
  /** Dài phía trước ngực, phía sau lưng tính từ đỉnh vai, px dọc khăn, nhân `rig.height` */
  front: z.number().default(70),
  back: z.number().default(60),
  /** Dày, px */
  thick: z.number().default(2.5),
  /** Tâm khăn trên vai: `0` sát cổ áo, `1` ở gốc tay */
  at: z.number().min(0).max(1).default(0.5),
});

/** Kính râm gài nẹp áo của người 3D (`pieces.neck.shades`): treo dưới đáy cổ áo bằng một gọng. docs/12-trang-phuc-3d.md#kính-gài-nẹp */
export const ShadesSchema = z.object({
  /** `rect` mắt chữ nhật bo góc, `round` mắt tròn */
  shape: z.enum(["rect", "round"]).default("rect"),
  /** Nửa chiều cao mắt kính, px */
  size: z.number().default(7),
  /** Mép trên mắt kính thấp hơn đáy cổ áo bấy nhiêu px */
  y: z.number().default(6),
  /** Gọng gài ở bên `left` (`+x` hệ thân, trái người mặc) hay `right`; kính nghiêng xuống phía kia */
  side: z.enum(["left", "right"]).default("left"),
  /** Nghiêng, độ */
  tilt: z.number().default(14),
  /** Màu mắt kính; gọng và nét màu mực */
  lens: z.string().default("#2a2b33"),
});

/** Dây chuyền của người 3D (`pieces.neck.necklace`): vòng quanh chân cổ, võng trước ngực, bám mặt thân. docs/12-trang-phuc-3d.md#dây-chuyền */
export const NecklaceSchema = z.object({
  /** `chain` dây mảnh liền, `pearl` chuỗi hạt tròn nối nhau */
  style: z.enum(["chain", "pearl"]).default("chain"),
  /** Màu dây hay màu hạt; bỏ trống là vàng (`chain`), trắng ngà (`pearl`) */
  color: z.string().optional(),
  /** Chỗ thấp nhất giữa ngực thấp hơn chân cổ bấy nhiêu px */
  drop: z.number().default(20),
  /** Bán kính dây (`chain`) hay bán kính hạt (`pearl`), px; bỏ trống là `0.75` / `1.9` */
  thick: z.number().optional(),
  /** Mặt dây ở chỗ thấp nhất: `none` không có, `round` hạt tròn dẹt, `drop` giọt nước */
  pendant: z.enum(["none", "round", "drop"]).default("round"),
  /** Bán kính mặt dây, px */
  size: z.number().default(3.6),
  /** Màu mặt dây; bỏ trống là màu dây */
  gem: z.string().optional(),
});

/** Bông tai của người 3D (`pieces.headAcc.earrings`): một cặp ở dái tai. docs/12-trang-phuc-3d.md#bông-tai */
export const EarringsSchema = z.object({
  /** `stud` nụ, `hoop` vòng tròn, `drop` dài thả có viên ở đáy */
  shape: z.enum(["stud", "hoop", "drop"]).default("stud"),
  /** Màu kim loại */
  color: z.string().default("#d9b44a"),
  /** Màu viên (nụ, viên ở đáy bông dài); bỏ trống là màu kim loại */
  gem: z.string().optional(),
  /** Bán kính nụ, bán kính vòng, bán kính viên ở đáy; lần bán kính sọ. Bỏ trống: `0.06` / `0.15` / `0.07` */
  size: z.number().optional(),
  /** Bông dài: từ lỗ xỏ tới đáy viên, lần bán kính sọ */
  length: z.number().default(0.36),
  /** Bán kính sợi kim loại, lần bán kính sọ */
  thick: z.number().default(0.014),
});

/**
 * Yếm mặc ngoài thân áo: mảng ngực từ cạp lên, hai dây vai vắt qua vai xuống lưng, vòng cạp quanh khối dưới eo — quần
 * yếm, yếm làm vườn, tạp dề yếm. Dựng thành mảng áo (`panels`), nét và cúc của kiểu trong vùng yếm bị che. px như
 * `panels`, độ cao tính từ hông nhân `rig.height`. docs/12-trang-phuc-3d.md#yếm
 */
export const BibSchema = z.object({
  /** Màu yếm, dây, vòng cạp; màu tô như mảng áo */
  color: MarkFillSchema.default("#46607e"),
  /** Mép trên mảng ngực cao hơn hông bấy nhiêu */
  top: z.number().default(78),
  /** Nửa rộng mép trên mảng ngực */
  width: z.number().positive().default(17),
  /** Mảng ngực nở thêm bấy nhiêu mỗi bên khi xuống tới cạp */
  flare: z.number().default(5),
  /** Cạp (chỗ mảng ngực gặp vòng cạp) cao hơn hông bấy nhiêu */
  waist: z.number().default(16),
  /** `true` vòng cạp quanh khối từ cạp xuống gấu áo, liền quần (quần yếm); `false` chỉ mảng ngực và dây (tạp dề yếm) */
  band: z.boolean().default(true),
  /** Bản dây vai */
  strap: z.number().positive().default(6),
  /** Tâm dây vắt qua đỉnh vai ở chỗ khối nửa rộng bấy nhiêu; nhỏ là sát cổ, dưới mép cổ áo thì cổ áo che dây */
  shoulder: z.number().positive().default(25),
  /** Tâm chân dây ở mép trên mảng ngực, cách đường giữa bấy nhiêu; bỏ trống là sát góc (`width − strap / 2`) */
  strapAt: z.number().positive().optional(),
  /** Dây sau lưng: `cross` chéo chữ X, `straight` thẳng song song */
  back: z.enum(["cross", "straight"]).default("cross"),
  /** Cúc ở chân dây trước ngực; `false` là không có */
  buttons: z.union([MarkFillSchema, z.literal(false)]).default("#cfc8b8"),
  /** Túi ngực: khung viền giữa mảng ngực */
  pocket: z.boolean().default(false),
  /** Nét viền, lần nét thân */
  line: z.number().min(0).default(0.5),
});

export const GarmentSchema = z.object({
  /** Kiểu áo trong `GARMENT_STYLES`: `bare` ngực trần, `tshirt` áo phông cổ tròn, `shirt` sơ mi, `polo`, `sweater` áo len, `suit` vest, `hoodie`, `blouse` cổ lá sen, `jumper` áo khoác khoá kéo cổ bẻ, `bomber`, `wrap` cổ chéo */
  style: z.enum(GARMENT_STYLE_NAMES).default("tshirt"),
  /** Vải rộng hơn thân bấy nhiêu, mỗi bên */
  ease: z.number().optional(),
  /** Độ suông `0…1`: gấu rộng bằng hông ở `0`, bằng vai ở `1` */
  fit: z.number().optional(),
  /** Eo co vào bấy nhiêu mỗi bên, sâu nhất giữa vành vai và gấu */
  waist: z.number().optional(),
  /** Gấu thấp hơn hông bấy nhiêu */
  hem: z.number().optional(),
  /** Mép trên của khối cao hơn khớp cổ bấy nhiêu; âm là thấp hơn */
  rise: z.number().optional(),
  /** Nửa rộng miệng cổ áo; áo khoác cổ V (`suit`, `blazer`, `cardigan`, `jumper`) đo ở vai chuẩn, co giãn theo vai người mặc */
  neck: z.number().optional(),
  /** Nửa rộng ve áo ở đỉnh ve (`suit`, `blazer`) hay ở mũi cổ (`jumper`), đo ở vai chuẩn, co giãn theo vai người mặc; kiểu khác bỏ qua */
  lapel: z.number().positive().optional(),
  /** Cổ áo phía trước, phía sau thấp hơn chỗ chạm hai bên bấy nhiêu, đo trên mặt khối; âm là cao hơn. `jumper`: chỗ khoá kéo dừng */
  neckFront: z.number().optional(),
  neckBack: z.number().optional(),
  /** Vát vai hạ bấy nhiêu px mỗi px ra ngang */
  slope: z.number().optional(),
  /** Như `slope` cho nhân vật `palette.clad`: vai thoải hơn để tay to buông thẳng */
  cladSlope: z.number().optional(),
  /** Bán kính bo góc giữa vát vai và thân */
  round: z.number().optional(),
  /** Bán kính bo góc gấu */
  hemRound: z.number().optional(),
  /** Đè dáng viền cổ trước của kiểu: `round` chữ U, `v` chữ V, `square` cổ vuông */
  neckline: z.enum(["round", "v", "square"]).optional(),
  /** `false` bỏ đặc điểm dán của kiểu (nét, chấm, mảng); cổ bẻ, viền gân, mũ trùm, cổ chéo vẫn dựng */
  marks: z.boolean().optional(),
  /** `false` bỏ bo gấu của `sweater`, `hoodie`, `cardigan`, `jumper` (vòng nét quanh gấu và vạch gân); kiểu khác bỏ qua. docs/12-trang-phuc-3d.md#thân-áo-dựng-khối */
  hemBand: z.boolean().optional(),
  /** Mảng màu kín, hoạ tiết, chỗ khoét lộ da (`fill: "skin"`); chỉ người 3D. docs/12-trang-phuc-3d.md#mảng-áo-và-hoạ-tiết */
  panels: z.array(PanelSchema).optional(),
  /** Áo trong và cà vạt ở miệng cổ chữ V của `blazer`, `cardigan`, `jumper`, `suit`; áo phanh vạt (`open`) thì cả khe giữa hai vạt */
  inner: InnerSchema.optional(),
  /** Áo khoác phanh vạt (`suit`, `blazer`; `bomber` mở khoá kéo): khe giữa hai mép vạt ở gấu rộng bấy nhiêu px, áo trong lộ từ cổ tới gấu; kiểu khác bỏ qua. docs/12-trang-phuc-3d.md#áo-khoác-phanh-vạt */
  open: z.number().positive().optional(),
  /** Yếm mặc ngoài thân áo; chỉ người 3D. docs/12-trang-phuc-3d.md#yếm */
  bib: BibSchema.optional(),
  /** Kiểu `wrap`: cổ chéo, dải cổ, đai; kiểu khác bỏ qua */
  wrap: WrapSchema.optional(),
  /** Hình in trên mặt khối, chỉ người 3D */
  prints: z.array(PrintSchema).optional(),
  /** Thẻ tên dán ngực, chỉ người 3D */
  badge: BadgeSchema.optional(),
  /** Lá cổ bẻ dựng lên ôm gáy, `0..1`: `0` gập xuống, `1` dựng hẳn; chỉ người 3D. docs/12-trang-phuc-3d.md#cổ-dựng */
  collarUp: z.number().min(0).max(1).optional(),
  /** Bụng phệ: thân nhô ra trước nhiều nhất bấy nhiêu px ở bụng, ra hai bên ít hơn; chỉ người 3D nhô ra trước. docs/12-trang-phuc-3d.md#bụng-phệ */
  belly: z.number().min(0).optional(),
  /** Bụng phệ ra hai bên bấy nhiêu lần `belly`; bỏ trống là `BELLY.side` (`0.45`), `0` là chỉ nhô ra trước. docs/12-trang-phuc-3d.md#bụng-phệ */
  bellySide: z.number().min(0).optional(),
  /** Ngực nở: nửa trước phồng thêm nhiều nhất bấy nhiêu px ở ngang ngực, liền một khối; chỉ người 3D. docs/12-trang-phuc-3d.md#ngực-nở */
  bust: z.number().min(0).optional(),
  /** Vân vải của thân áo (và tay áo cùng màu); chỉ người 3D. docs/12-trang-phuc-3d.md#vân-vải */
  fabric: FabricSchema.optional(),
  /** Màu bo dệt gân (cổ, cổ tay, gấu) của `bomber`; bỏ trống là màu áo tối đi. docs/12-trang-phuc-3d.md#áo-bomber */
  trim: z.string().optional(),
});

/**
 * Tay áo, quần, giày đi theo thân áo này, đè `palette` của nhân vật khi thân áo ấy đang mặc — áo thay qua `items`
 * (đồ Tây sang yukata) đổi luôn màu và độ dài tay áo, ống quần. Chỉ người 3D đọc. docs/01-rig.md#đồ-thay-được-items-và-equip
 */
export const PiecePaletteSchema = z.object({
  sleeve: z.string().optional(),
  sleeveLength: z.number().min(0).max(1).optional(),
  sleeveFlare: z.number().min(0).optional(),
  trouser: z.string().optional(),
  trouserLength: z.number().min(0).max(1).optional(),
  shoe: z.string().optional(),
  shoeStyle: z.enum(SHOE_KINDS).optional(),
  sole: z.string().optional(),
});

export const SKIRT_STYLES = ["cone", "wrap", "apron"] as const;

/** Vạt dài quấn (`skirt.style: "wrap"`). docs/12-trang-phuc-3d.md#vạt-dài-quấn */
export const WrapHemSchema = z.object({
  /** Mép vạt trên ở cạp lệch sang bên phải người mặc bấy nhiêu px */
  overlap: z.number().default(22),
  /** Tới gấu mép vạt lệch thêm bấy nhiêu px về bên phải người mặc */
  slant: z.number().default(6),
});

/** Tạp dề (`skirt.style: "apron"`). docs/12-trang-phuc-3d.md#tạp-dề */
export const ApronSchema = z.object({
  /** Nửa rộng tấm */
  width: z.number().default(38),
  /** Dây cạp dày bấy nhiêu px; `0` là không có */
  band: z.number().default(5),
  /** Màu dây cạp và nơ; bỏ trống là màu tấm */
  tieColor: z.string().optional(),
  /** Mỗi cánh nơ sau lưng dài bấy nhiêu px; `0` là không có nơ */
  bow: z.number().default(13),
});

/** Váy dựng khối: nón cụt treo ở hông, chiếu theo góc của thân. docs/12-trang-phuc-3d.md#váy-dựng-khối */
export const SkirtSchema = z.object({
  /** Bỏ trống là `cone` nón cụt trong nhóm thân; `wrap` vạt dài quấn và `apron` tạp dề treo ở hông, chỉ người 3D dựng */
  style: z.enum(SKIRT_STYLES).optional(),
  /** Cạp cao hơn hông bấy nhiêu, nhân `rig.height` */
  rise: z.number().default(27),
  /** Nửa rộng cạp */
  waist: z.number().default(40),
  /** Gấu thấp hơn cạp bấy nhiêu khi đùi buông thẳng, nhân `rig.height` */
  length: z.number().default(52),
  /** Gấu rộng hơn cạp bấy nhiêu mỗi bên; âm là gấu hẹp hơn cạp (váy bút chì), không hẹp hơn hai đùi */
  flare: z.number().default(12),
  /** Số nếp quanh khối; `0` là trơn */
  pleats: z.number().default(8),
  /** Kiểu `wrap`: mép vạt trên; kiểu khác bỏ qua */
  wrap: WrapHemSchema.optional(),
  /** Kiểu `apron`: tấm, dây cạp, nơ; kiểu khác bỏ qua */
  apron: ApronSchema.optional(),
  /** Vân vải của váy `cone`; chỉ người 3D. docs/12-trang-phuc-3d.md#vân-vải */
  fabric: FabricSchema.optional(),
});

/**
 * Ria mép vẽ trên lớp mồm của người 3D, bám mép trên của khẩu hình: dải thon hai đầu, px của đầu cao 130 như nét mặt.
 * docs/01-rig.md#ria-mép
 */
export const MoustacheSchema = z.object({
  /** Nửa rộng dải, tính từ giữa nhân trung */
  width: z.number().min(2).default(16),
  /** Bề dày ở giữa */
  thick: z.number().min(0.5).default(4.5),
  /** Mép dưới ở giữa cách mép trên của khẩu hình bấy nhiêu */
  gap: z.number().default(3.5),
  /** Hai đầu thấp hơn giữa bấy nhiêu; âm là hai đầu vểnh lên */
  droop: z.number().default(3),
  /** Bề dày ở hai đầu, lần bề dày ở giữa */
  taper: z.number().min(0).max(1).default(0.3),
  /** Hở giữa nhân trung bấy nhiêu; `0` là một dải liền */
  part: z.number().min(0).default(0),
  /** Nét viền mực; `0` là không viền */
  line: z.number().min(0).default(0.8),
  /** Màu; bỏ trống là màu tóc (`pieces.hair.color`) */
  color: z.string().optional(),
});

/** Râu trên mặt: mỗi phần một khoá, chỉ phần khai mới vẽ. docs/01-rig.md#ria-mép */
export const BeardSchema = z.object({
  moustache: MoustacheSchema.optional(),
});

/** Khai trước `CharacterSchema` vì `items` cần tới; `PIECE_KEYS` bên dưới kiểm lại cho khớp. */
const PIECE_KEY_NAMES = [
  "torso",
  "neck",
  "hair",
  "crown",
  "headAcc",
  "faceAcc",
  "hem",
  "torsoAcc",
  "handRight",
  "handLeft",
] as const;

/**
 * Config của một socket bất kỳ: hợp mọi trường mà các socket dùng tới. Một vật cắm được
 * vào nhiều socket nên không biết trước mình cần trường nào; socket bỏ qua trường thừa.
 */
export const SocketPieceSchema = piece.extend({
  src: z.enum(["none", "sculpt"]).default("none"),
  glasses: GlassesSchema.optional(),
  hat: HatSchema.optional(),
  pin: PinSchema.optional(),
  headband: HeadbandSchema.optional(),
  drape: DrapeSchema.optional(),
  shades: ShadesSchema.optional(),
  necklace: NecklaceSchema.optional(),
  earrings: EarringsSchema.optional(),
  clips: z.array(ClipSchema).optional(),
  garment: GarmentSchema.optional(),
  palette: PiecePaletteSchema.optional(),
  skirt: SkirtSchema.optional(),
  sculpt: SculptSchema.optional(),
  ...HAIR_LOOK_FIELDS,
});

/** Một vật thay được: config ở từng socket nó cắm được. Mỗi lúc chỉ một socket giữ nó. */
export const ItemSchema = z.partialRecord(z.enum(PIECE_KEY_NAMES), SocketPieceSchema);

/** Tên vật chiếm socket; `null` là socket trống, `BASE_ITEM` là trả về mảnh nền trong `pieces`. */
export const EquipMapSchema = z.partialRecord(z.enum(PIECE_KEY_NAMES), z.string().nullable());
/** Một bước: tên bộ đồ trong `outfits`, hoặc thẳng một map socket → vật */
const EquipStepSchema = z.union([z.string(), EquipMapSchema]);
export const EquipSchema = z.union([EquipStepSchema, z.array(EquipStepSchema)]);

/** Giá trị `equip` đưa socket về mảnh nền trong `pieces`. */
export const BASE_ITEM = "base";

const rest = (k: keyof typeof FACE_REST) =>
  z.number().min(FACE_REST[k].min).max(FACE_REST[k].max).default(FACE_REST[k].def);

/** Số đè lên dáng mắt `face.eyeShape`, trường nào bỏ trống lấy của dáng. docs/01-rig.md#mắt-người */
const EyeOverSchema = z.object(
  Object.fromEntries(EYE_SHAPE_FIELDS.map((k) => [k, z.number().optional()])) as Record<
    keyof EyeShape,
    z.ZodOptional<z.ZodNumber>
  >,
);

/** Số đè lên dáng mồm `face.mouthShape`, trường nào bỏ trống lấy của dáng. docs/01-rig.md#mồm-anime */
const MouthOverSchema = z.object(
  Object.fromEntries(MOUTH_SHAPE_FIELDS.map((k) => [k, z.number().optional()])) as Record<
    keyof MouthShape,
    z.ZodOptional<z.ZodNumber>
  >,
);

export const CharacterSchema = z.object({
  schemaVersion: z
    .literal(CHARACTER_VERSION, {
      error: "JSON nhân vật thuộc phiên bản schema khác; cần bản @stickman3d/rig khớp với nó",
    })
    .default(CHARACTER_VERSION),
  name: z.string().default("common"),
  rig: z
    .object({
      stroke: z.number().default(6),
      /**
       * Nhân vào mọi đoạn thân/tay/chân; đầu `human` theo `head.heads`. Có `stature` thì trường này suy từ nó lúc nạp
       * (`parseCharacter`). docs/01-rig.md#chiều-cao-và-cỡ-đầu
       */
      height: z.number().default(1),
      /** Chiều cao người gót → đỉnh sọ, mét: khai thì `height` tính từ đây. docs/01-rig.md#chiều-cao-và-cỡ-đầu */
      stature: z.number().positive().optional(),
      /** Nửa khoảng cách hai khớp vai */
      shoulderHalf: z.number().default(40),
      /** Khớp vai tụt xuống dưới đỉnh thân bấy nhiêu */
      shoulderDrop: z.number().default(20),
      hipHalf: z.number().default(22),
    })
    .prefault({}),
  head: z
    .object({
      /** Đầu cầu: nhân bề ngang, bề cao khối đầu; đầu `human` không đọc (dùng `heads`, `aspect`) */
      scaleX: z.number().default(1),
      scaleY: z.number().default(1),
      /**
       * Đầu `human`: chiều cao người (gót → đỉnh sọ) bằng bấy nhiêu lần chiều cao đầu (cằm → đỉnh sọ); kẹp
       * `HEADS.min..HEADS.max`. docs/01-rig.md#chiều-cao-và-cỡ-đầu
       */
      heads: z.number().default(HEADS.def),
      /** Đầu `human`: bề ngang đầu chia chiều cao đầu; kẹp `HEAD_ASPECT.min..HEAD_ASPECT.max` */
      aspect: z.number().default(HEAD_ASPECT.def),
      /** Dáng khối đầu: `human` có quai hàm, cằm, tai, mũi. docs/01-rig.md#người-3d-mặc-đồ */
      form: z.enum(["sphere", "human"]).default("sphere"),
      /**
       * THỬ (feat/real-head-proto): hình hàm của đầu `human` — `v` thon thẳng từ gò má, `square` quai hàm vuông, hay số
       * 0..1 pha `v` (0) sang `square` (1) của kiểu mặt
       */
      jaw: z.union([z.enum(["v", "square"]), z.number().min(0).max(1)]).default("v"),
      /**
       * THỬ (feat/real-head-proto): kiểu mặt của đầu `human` (`FACES` của core/humanHead.ts) — gói mũi, đường nghiêng mặt,
       * cằm và hàm; `jaw`, `nose`, `aspect`, `heads` chồng lên. docs/01-rig.md#người-3d-mặc-đồ
       */
      face: z.enum(["asian", "western", "anime"]).default("asian"),
      /** THỬ (feat/real-head-proto): mũi khối riêng của đầu `human` — `length` nhân độ dài từ gốc giữa hai mắt tới chóp, `out` nhân độ nhô */
      nose: z
        .object({
          length: z.number().min(0.6).max(1.5).default(1),
          out: z.number().min(0).max(2).default(1),
        })
        .prefault({}),
    })
    .prefault({}),
  palette: z
    .object({
      line: z.string().default(INK),
      skin: z.string().default("#f0d9b8"),
      garment: z.string().default("#5b6ea8"),
      sleeve: z.string().default("#1a1a1a"),
      trouser: z.string().default("#1a1a1a"),
      /** Bề dày tay, chân; bỏ trống thì theo `clad`: `limbWidths` */
      sleeveWidth: z.number().optional(),
      /** Tay áo người 3D `clad` loe: miệng tay rộng hơn cổ tay bấy nhiêu px (bán kính), rộng dần từ vai; bàn tay giữ cỡ theo `sleeveWidth`. docs/01-rig.md#người-3d-mặc-đồ */
      sleeveFlare: z.number().min(0).default(0),
      trouserWidth: z.number().optional(),
      clad: z.boolean().default(false),
      /** Phần tay phủ màu `sleeve` từ vai, `0..1`; người 3D `clad` đọc, phần còn lại màu da */
      sleeveLength: z.number().min(0).max(1).default(1),
      /** Phần chân phủ màu `trouser` từ hông, `0..1`; người 3D `clad` đọc, phần còn lại màu da */
      trouserLength: z.number().min(0).max(1).default(1),
      /** Gốc cánh tay của người 3D `clad` to thêm bấy nhiêu phần: vai, bắp tay lồi khỏi sườn áo; nam vạm vỡ quanh `0,7` */
      bicep: z.number().min(0).max(1).default(0),
      /** Màu giày của người 3D `clad` */
      shoe: z.string().default("#2b2623"),
      /** Kiểu giày dép của người 3D `clad`, khoá của `SHOE_STYLES`. docs/12-trang-phuc-3d.md#giày-dép */
      shoeStyle: z.enum(SHOE_KINDS).default(DEFAULT_SHOE),
      /** Màu đế giày; bỏ trống là màu đế của kiểu (`SHOE_STYLES[…].soleColor`) hay màu giày sẫm lại */
      sole: z.string().optional(),
      /** Độ cong nét chi `0..1`; `0` là hai đoạn thẳng gãy ở khuỷu, gối. docs/01-rig.md#vẽ-chi */
      limbCurve: z.number().min(0).max(1).default(LIMB_CURVE),
    })
    .prefault({}),
  face: z
    .object({
      offsetY: z.number().default(0),
      eyeGap: z.number().default(26),
      mouthGap: z.number().default(34),
      /** Má ửng `0..1` của người 3D, màu suy từ `palette.skin` (`blushColor`); `0` tắt */
      blush: z.number().min(0).max(1).default(0),
      /** Nét mặt nghỉ riêng của nhân vật, mặc định và khoảng ở `FACE_REST`. docs/01-rig.md#nét-mặt-riêng */
      eyeScale: rest("eyeScale"),
      eyeWidth: rest("eyeWidth"),
      lid: rest("lid"),
      shine: rest("shine"),
      browWidth: rest("browWidth"),
      browTilt: rest("browTilt"),
      /** Dáng mắt người của đầu `human`, khoá của `EYE_SHAPES`; `eye` đè từng số của dáng. docs/01-rig.md#mắt-người */
      eyeShape: z.enum(EYE_SHAPE_KINDS).default("male"),
      eye: EyeOverSchema.optional(),
      /**
       * Dáng mồm anime của đầu `human`, khoá của `MOUTH_SHAPES`; bỏ trống là mồm chibi. `mouth` đè từng số của dáng.
       * docs/01-rig.md#mồm-anime
       */
      mouthShape: z.enum(MOUTH_SHAPE_KINDS).optional(),
      mouth: MouthOverSchema.optional(),
      /** Râu trên mặt của người 3D, màu bỏ trống là màu tóc. docs/01-rig.md#ria-mép */
      beard: BeardSchema.optional(),
      wrinkle: z
        .object({
          kind: z.enum(["none", "light", "deep"]).default("none"),
          color: z.string().default("#9c8367"),
          width: z.number().default(1),
          /** Dịch cả cụm lên xuống; mỗi ảnh đầu một tỉ lệ trán khác nhau */
          dy: z.number().default(0),
        })
        .prefault({}),
    })
    .prefault({}),
  pieces: z
    .object({
      /** `sculpt` là thân áo dựng khối, số đo ở `garment` */
      torso: piece
        .extend({
          src: z.enum(["none", "sculpt"]).default("none"),
          garment: GarmentSchema.optional(),
          /** Tay áo, quần, giày của bộ áo này, đè `palette`; chỉ người 3D */
          palette: PiecePaletteSchema.optional(),
        })
        .prefault({}),
      /** Khăn quàng, cà vạt, yếm; `sculpt` là khăn vắt vai (`drape`), kính gài nẹp (`shades`) và dây chuyền (`necklace`) của người 3D */
      neck: piece
        .extend({
          src: z.enum(["none", "sculpt"]).default("none"),
          drape: DrapeSchema.optional(),
          shades: ShadesSchema.optional(),
          necklace: NecklaceSchema.optional(),
        })
        .prefault({}),
      hair: piece
        .extend({
          src: z.enum(["none", "sculpt"]).default("none"),
          sculpt: SculptSchema.optional(),
          ...HAIR_LOOK_FIELDS,
        })
        .prefault({}),
      /** Mũ; `sculpt` là mũ dựng khối của người 3D, số đo ở `hat` */
      crown: piece
        .extend({
          src: z.enum(["none", "sculpt"]).default("none"),
          hat: HatSchema.optional(),
        })
        .prefault({}),
      /** Phụ kiện đội trên mũ / bám sọ: sừng, tai, vòng hoa — đứng yên khi lắc đầu; `sculpt` là trâm cài búi (`pin`), bông tai (`earrings`) và băng đô (`headband`) của người 3D */
      headAcc: piece
        .extend({
          src: z.enum(["none", "sculpt"]).default("none"),
          pin: PinSchema.optional(),
          earrings: EarringsSchema.optional(),
          headband: HeadbandSchema.optional(),
        })
        .prefault({}),
      /** Phụ kiện dán lên mặt: kính, sẹo, mặt nạ — trôi đúng bằng nét mặt; `sculpt` là kính dựng khối */
      faceAcc: piece
        .extend({
          src: z.enum(["none", "sculpt"]).default("none"),
          glasses: GlassesSchema.optional(),
        })
        .prefault({}),
      /** `sculpt` là váy dựng khối, số đo ở `skirt` */
      hem: piece
        .extend({
          src: z.enum(["none", "sculpt"]).default("none"),
          skirt: SkirtSchema.optional(),
        })
        .prefault({}),
      /**
       * Đồ giắt, kẹp trên áo, chồng lên thân áo đang mặc (đổi `torso` không mất); `sculpt` là đồ giắt dựng khối (`clips`) của
       * người 3D: bộ đàm, camera đeo ngực, huy hiệu
       */
      torsoAcc: piece
        .extend({
          src: z.enum(["none", "sculpt"]).default("none"),
          clips: z.array(ClipSchema).optional(),
        })
        .prefault({}),
      handRight: piece.prefault({}),
      handLeft: piece.prefault({}),
    })
    .prefault({}),
  /** Vật thay được — rìu, áo giáp, kính. Scene và hành động gọi tên ở đây qua `equip`. docs/01-rig.md */
  items: z.record(z.string(), ItemSchema).default({}),
  /** Bộ đồ: một tên trải ra nhiều socket. Chỉ là cách viết gọn của một bước `equip` */
  outfits: z.record(z.string(), EquipMapSchema).default({}),
});

export type CharacterData = z.infer<typeof CharacterSchema>;
export type PieceKey = keyof CharacterData["pieces"];
export const PIECE_KEYS = PIECE_KEY_NAMES satisfies readonly PieceKey[];

export type Sculpt = z.infer<typeof SculptSchema>;
export type Glasses = z.infer<typeof GlassesSchema>;
export type Hat = z.infer<typeof HatSchema>;
export type Moustache = z.infer<typeof MoustacheSchema>;
export type Beard = z.infer<typeof BeardSchema>;
export type Pin = z.infer<typeof PinSchema>;
export type Drape = z.infer<typeof DrapeSchema>;
export type Shades = z.infer<typeof ShadesSchema>;
export type Necklace = z.infer<typeof NecklaceSchema>;
export type Earrings = z.infer<typeof EarringsSchema>;
export type Headband = z.infer<typeof HeadbandSchema>;
export type Clip = z.infer<typeof ClipSchema>;
export type Garment = z.infer<typeof GarmentSchema>;
export type Wrap = z.infer<typeof WrapSchema>;
export type Open = z.infer<typeof OpenSchema>;
export type Letters = z.infer<typeof LettersSchema>;
export type Print = z.infer<typeof PrintSchema>;
export type PrintShape = (typeof PRINT_SHAPE_NAMES)[number];
export type PrintFont = (typeof PRINT_FONTS)[number];
export type Badge = z.infer<typeof BadgeSchema>;
export type Panel = z.infer<typeof PanelSchema>;
export type Bib = z.infer<typeof BibSchema>;
export type Pattern = z.infer<typeof PatternSchema>;
export type Fabric = z.infer<typeof FabricSchema>;
export type Inner = z.infer<typeof InnerSchema>;
export type Tie = z.infer<typeof TieSchema>;
export type Obi = z.infer<typeof ObiSchema>;
export type ObiKnot = (typeof OBI_KNOTS)[number];
export type Skirt = z.infer<typeof SkirtSchema>;
export type SkirtStyle = (typeof SKIRT_STYLES)[number];
export type WrapHem = z.infer<typeof WrapHemSchema>;
export type Apron = z.infer<typeof ApronSchema>;
export type GarmentStyle = (typeof GARMENT_STYLE_NAMES)[number];
export type GlassesShape = (typeof GLASSES_SHAPES)[number];
export type SculptStyle = (typeof SCULPT_STYLE_NAMES)[number];
export type PieceData = CharacterData["pieces"][PieceKey];
export type SocketPiece = z.infer<typeof SocketPieceSchema>;
export type ItemData = z.infer<typeof ItemSchema>;
export type EquipMap = z.infer<typeof EquipMapSchema>;
export type EquipStep = z.infer<typeof EquipStepSchema>;
export type Equip = z.infer<typeof EquipSchema>;

export const equipSteps = (e?: Equip): EquipStep[] =>
  e === undefined ? [] : Array.isArray(e) ? e : [e];

/**
 * Nối các bước theo thứ tự, bước sau đè bước trước ở đúng socket nó nhắc tới. Tên bộ đồ
 * giữ nguyên chỗ trong chuỗi: phải có JSON nhân vật mới trải ra socket được, mà scene
 * ghép `equip` thì chưa biết ai diễn.
 */
export function composeEquip(...parts: (Equip | undefined)[]): EquipStep[] {
  const out: EquipStep[] = [];
  for (const p of parts)
    for (const step of equipSteps(p)) {
      const last = out[out.length - 1];
      if (typeof step === "object" && typeof last === "object")
        out[out.length - 1] = { ...last, ...step };
      else out.push(step);
    }
  return out;
}

/** Socket → vật đang chiếm, đã trải bộ đồ. Thiếu khoá là mảnh nền, `null` là socket trống. */
export function equipMap(c: CharacterData, e?: Equip): EquipMap {
  const o: EquipMap = {};
  for (const step of equipSteps(e))
    Object.assign(o, typeof step === "string" ? (c.outfits[step] ?? {}) : step);
  return o;
}

/**
 * Mảnh thật của từng socket sau khi mặc. Vật lạ hoặc vật không khai socket ấy thì giữ
 * mảnh nền — `equipProblems` là chỗ báo, chứ giữa chừng phim không cởi đồ người ta ra.
 */
export function equipPieces(c: CharacterData, e?: Equip): CharacterData["pieces"] {
  const m = equipMap(c, e);
  const keys = Object.keys(m) as PieceKey[];
  if (!keys.length) return c.pieces;
  // `SocketPiece` có đủ trường của mọi socket nên gán vào socket nào cũng hợp lệ
  const out = { ...c.pieces } as Record<PieceKey, PieceData>;
  for (const k of keys) {
    const name = m[k];
    if (name === undefined || name === BASE_ITEM) continue;
    if (name === null) out[k] = { ...c.pieces[k], src: "none" };
    else out[k] = (c.items[name]?.[k] as PieceData | undefined) ?? out[k];
  }
  return out as CharacterData["pieces"];
}

/** Nhân vật với `pieces` đã mặc xong; mọi chỗ vẽ và mọi công thức hình học đi qua bản này. */
/** `palette` của nhân vật cộng phần thân áo đang mặc đè lên (`pieces.torso.palette`): tay áo, quần, giày người 3D vẽ */
export const wornPalette = <P extends object>(c: {
  palette: P;
  pieces: { torso: { palette?: Partial<P> } };
}): P => {
  const o = c.pieces.torso.palette;
  if (!o) return c.palette;
  const out = { ...c.palette };
  for (const [k, v] of Object.entries(o))
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
};

export const equipCharacter = (c: CharacterData, e?: Equip): CharacterData => {
  const pieces = equipPieces(c, e);
  return pieces === c.pieces ? c : { ...c, pieces };
};

/** Tên vật / bộ đồ mà `equip` gọi tới mà nhân vật không có. Rỗng là sạch. */
export function equipProblems(c: CharacterData, e?: Equip): string[] {
  const bad: string[] = [];
  for (const step of equipSteps(e)) {
    if (typeof step === "string") {
      if (!c.outfits[step]) bad.push(`không có bộ đồ \`${step}\``);
      continue;
    }
    for (const [k, name] of Object.entries(step))
      if (name !== null && name !== BASE_ITEM) {
        if (!c.items[name]) bad.push(`không có vật \`${name}\``);
        else if (!c.items[name][k as PieceKey]) bad.push(`vật \`${name}\` không cắm vào \`${k}\``);
      }
  }
  return bad;
}

/** Socket không còn trong `PIECE_KEYS`: JSON nhân vật, hành động và cảnh ở mọi đời bỏ nó lặng lẽ */
const GONE_SOCKETS = ["chin", "sleeveNear", "sleeveFar", "hairBack"];

/** Bỏ socket không còn khỏi một map socket → giá trị (`pieces`, một vật của `items`, bộ đồ) */
const dropGone = (map: unknown) => {
  if (map && typeof map === "object" && !Array.isArray(map))
    for (const k of GONE_SOCKETS) delete (map as Record<string, unknown>)[k];
};

/** Bỏ socket không còn khỏi một `equip` thô: tên bộ đồ, map hay mảng các bước */
export const dropGoneEquip = (e: unknown) => {
  for (const step of Array.isArray(e) ? e : [e]) dropGone(step);
};

/** Tên kênh tay chân, socket bàn tay đời cũ → tên theo phải / trái của người, cho `migrate*` */
export const SIDE_RENAMES: Readonly<Record<string, string>> = {
  armNear: "armRight",
  armFar: "armLeft",
  legNear: "legRight",
  legFar: "legLeft",
  handNear: "handRight",
  handFar: "handLeft",
};

/** Đổi khoá đời cũ của một map thô tại chỗ (`SIDE_RENAMES`), giữ thứ tự khoá */
export const renameSideKeys = (map: unknown) => {
  if (!map || typeof map !== "object" || Array.isArray(map)) return;
  const o = map as Record<string, unknown>;
  if (!Object.keys(o).some((k) => k in SIDE_RENAMES)) return;
  const entries = Object.entries(o);
  for (const k of Object.keys(o)) delete o[k];
  for (const [k, v] of entries) o[SIDE_RENAMES[k] ?? k] = v;
};

/** `renameSideKeys` cho một `equip` thô: tên bộ đồ, map hay mảng các bước */
export const renameSideEquip = (e: unknown) => {
  for (const step of Array.isArray(e) ? e : [e]) renameSideKeys(step);
};

/** Tên mốc người (`anchorAt`) hay khối va chạm (`touch` của món) đời cũ → phải / trái: `wristNear` → `wristRight` */
export const renameSideName = (k: unknown): unknown =>
  typeof k === "string" && /^[a-z]+(Near|Far)$/.test(k)
    ? k.replace(/Near$/, "Right").replace(/Far$/, "Left")
    : k;

/** Đổi tên kênh đời cũ trong một mảng thô (`mask`) */
export const renameSideList = (a: unknown): unknown =>
  Array.isArray(a) ? a.map((k) => (typeof k === "string" ? (SIDE_RENAMES[k] ?? k) : k)) : a;

/** Nâng JSON đời cũ lên `CHARACTER_VERSION`. File mới hơn thì trả nguyên để zod báo lỗi. */
export function migrateCharacter(json: unknown): unknown {
  if (!json || typeof json !== "object" || Array.isArray(json)) return json;
  const o = structuredClone(json) as Record<string, unknown>;
  const from = typeof o.schemaVersion === "number" ? o.schemaVersion : 0;
  if (from > CHARACTER_VERSION) return o;
  // v1 → v2 thêm `items` / `outfits`; thiếu thì nhân vật chỉ có mảnh nền, đúng như trước
  // v2 → v3 thêm `palette.limbCurve` và `palette.shade`; thiếu thì lấy mặc định, không phải viết gì
  // v5 → v6 chỉ còn `none` và `sculpt`: socket ảnh, bộ phận vẽ code thành trống; bỏ `face.turn`, `face.moustache`,
  // `head.shape`, `head.dx`, `head.dy`
  if (from < 6) {
    if (o.face && typeof o.face === "object")
      for (const k of ["turn", "moustache"]) delete (o.face as Record<string, unknown>)[k];
    if (o.head && typeof o.head === "object")
      for (const k of ["shape", "dx", "dy"]) delete (o.head as Record<string, unknown>)[k];
    const sockets = [
      o.pieces,
      ...Object.values((o.items ?? {}) as Record<string, unknown>),
    ] as Record<string, Record<string, unknown> | undefined>[];
    for (const group of sockets)
      for (const pc of Object.values(group ?? {}))
        if (pc && typeof pc === "object" && pc.src !== "sculpt") pc.src = "none";
  }
  // v7 → v8 thêm `rig.stature`, `head.heads`, `head.aspect`, `head.face`: đầu `human` theo số đầu, thiếu thì lấy mặc định
  // (`head.face` thiếu là `asian`)
  // v6 → v7 socket bàn tay theo phải / trái của người: `handNear` → `handRight`, `handFar` → `handLeft`
  if (from < 7) {
    renameSideKeys(o.pieces);
    for (const group of [o.items, o.outfits])
      if (group && typeof group === "object") Object.values(group).forEach(renameSideKeys);
  }
  dropGone(o.pieces);
  for (const group of [o.items, o.outfits])
    if (group && typeof group === "object") Object.values(group).forEach(dropGone);
  o.schemaVersion = CHARACTER_VERSION;
  return o;
}

/** Bề dày tay, chân mặc định: nét que `10`, người `clad` dày như tay áo, ống quần */
export const LIMB_WIDTH = { stick: 10, clad: { sleeve: 15, trouser: 17 } } as const;

/** Bề dày tay, chân của `palette`: trường bỏ trống lấy `LIMB_WIDTH` theo `clad` */
export const limbWidths = (p: { clad?: boolean; sleeveWidth?: number; trouserWidth?: number }) => ({
  sleeve: p.sleeveWidth ?? (p.clad ? LIMB_WIDTH.clad.sleeve : LIMB_WIDTH.stick),
  trouser: p.trouserWidth ?? (p.clad ? LIMB_WIDTH.clad.trouser : LIMB_WIDTH.stick),
});

export const defaultCharacter = (): CharacterData => CharacterSchema.parse({});

/** JSON nhân vật → `CharacterData` qua `migrateCharacter` và zod; có `rig.stature` thì `rig.height` tính từ nó (`heightOfStature`) */
export const parseCharacter = (json: unknown) => {
  const r = CharacterSchema.safeParse(migrateCharacter(json));
  if (r.success && r.data.rig.stature !== undefined)
    r.data.rig.height = heightOfStature(r.data.rig.stature, r.data.head);
  return r;
};

export { RIG };
