import * as THREE from 'three';

// Bảng màu soạn thẳng ở không gian hiển thị, bỏ quản lý màu cho khỏi lệch tông.
THREE.ColorManagement.enabled = false;

type Vec3 = [number, number, number];
const v3 = () => new THREE.Vector3();
/** Số đèn cục bộ tối đa, và số đèn trong đó được bản đồ bóng (theo thứ tự khai). */
export const MAX_LAMPS = 4;
export const MAX_LAMP_SHADOWS = 2;

/** Uniform dùng chung: mọi vật liệu cầm cùng object nên đổi giờ trong ngày hay bộ đèn là đổi một chỗ. */
export const G = {
  uLightDir: { value: new THREE.Vector3(0.3, 0.8, 0.55).normalize() },
  uLightColor: { value: new THREE.Color(1.05, 1.0, 0.92) },
  uKey: { value: 1 },
  uKeyWrap: { value: 0 },
  uKeyFill: { value: 0 },
  uKeySpread: { value: 0 },
  /** Độ đậm bóng đổ đèn chính, 0–1: ánh dội trong phòng làm bóng không đen hẳn */
  uKeyShade: { value: 1 },
  uRoomGain: { value: 1 },
  uShadowTint: { value: new THREE.Color(0.46, 0.5, 0.74) },
  uAmbient: { value: new THREE.Color(0.55, 0.68, 0.95) },
  uShadowMap: { value: null as THREE.Texture | null },
  uShadowMatrix: { value: new THREE.Matrix4() },
  uShadowTexel: { value: 1 / 2048 },
  /** x cỡ texel (three), y chiều sâu hộp, z độ loe bóng theo khoảng cách, w bán kính lọc tối đa (texel) */
  uShadowInfo: { value: new THREE.Vector4(0.01, 30, 0.015, 3) },
  uSun: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color() },
  uWinC: { value: v3() },
  uWinU: { value: v3() },
  uWinV: { value: v3() },
  uWinN: { value: v3() },
  /** x cột, y hàng ô kính, z và w nửa bề song cửa theo bề ngang và bề cao một ô */
  uWinBars: { value: new THREE.Vector4(1, 1, 0, 0) },
  uSunMap: { value: null as THREE.Texture | null },
  uSunMatrix: { value: new THREE.Matrix4() },
  /** x texel uv, y chiều sâu hộp, z có bóng */
  uSunInfo: { value: new THREE.Vector3(1 / 1024, 30, 0) },
  uLampCount: { value: 0 },
  uLampPos: { value: Array.from({ length: MAX_LAMPS }, v3) },
  uLampDir: { value: Array.from({ length: MAX_LAMPS }, v3) },
  uLampColor: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Color(0, 0, 0)) },
  /** x cos mép ngoài, y cos mép trong, z tầm (three), w ô bản đồ bóng (−1 không bóng) */
  uLampCone: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector4(-2, -1, 1, -1)) },
  /** Đèn cục bộ thắp người (vật liệu `PERSON`) ra sao: 0 không thắp, 1 ấm đều như da, 2 dải như đồ (`LampPeople`) */
  uLampPeople: { value: Array.from({ length: MAX_LAMPS }, () => 0) },
  uSpotMap0: { value: null as THREE.Texture | null },
  uSpotMap1: { value: null as THREE.Texture | null },
  uSpotMatrix: { value: Array.from({ length: MAX_LAMP_SHADOWS }, () => new THREE.Matrix4()) },
  /** x near, y far, z texel uv, w cỡ một ô bản đồ bóng (three) ở độ sâu 1: `2·tan(fov/2) / cỡ bản đồ` */
  uSpotInfo: { value: Array.from({ length: MAX_LAMP_SHADOWS }, () => new THREE.Vector4(0.1, 10, 1 / 1024, 2 / 1024)) },
  uTime: { value: 0 },
  /** Kiểu vẽ của `render({ shade })`: 0 `paint`, 1 `cel` (nét một màu `uCelInk` đứt quãng, không vỏ ngược), 2 `manga` */
  uShade: { value: 0 },
  /** Cỡ ô lưới chấm của kiểu `manga`, điểm ảnh render */
  uDot: { value: 6 },
  uCelInk: { value: new THREE.Color('#1e2326') },
};

const POISSON = /* glsl */ `const vec2 PD[16] = vec2[](
  vec2(-0.9420, -0.3991), vec2(0.9456, -0.7689), vec2(-0.0942, -0.9294), vec2(0.3450, 0.2939),
  vec2(-0.9159, 0.4577), vec2(-0.8154, -0.8791), vec2(-0.3828, 0.2768), vec2(0.9748, 0.7565),
  vec2(0.4432, -0.9751), vec2(0.5374, -0.4737), vec2(-0.2650, -0.4189), vec2(0.7920, 0.1909),
  vec2(-0.2419, 0.9971), vec2(-0.8141, 0.9144), vec2(0.1998, 0.7864), vec2(0.1438, -0.1410));`;

/** Nhiễu thế giới và mặt nạ đứt nét của kiểu `cel`: `inkKeep(p)` 0 ở chỗ nét đứt, `p` là toạ độ lưới nhân tỉ lệ vật. */
export const NOISE = /* glsl */ `
float hash13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(
    mix(mix(hash13(i), hash13(i+vec3(1,0,0)), f.x), mix(hash13(i+vec3(0,1,0)), hash13(i+vec3(1,1,0)), f.x), f.y),
    mix(mix(hash13(i+vec3(0,0,1)), hash13(i+vec3(1,0,1)), f.x), mix(hash13(i+vec3(0,1,1)), hash13(i+vec3(1,1,1)), f.x), f.y),
    f.z);
}
float inkKeep(vec3 p){ return smoothstep(0.26, 0.3, vnoise(p * 3.0)); }
`;
/** Toạ độ lưới nhân tỉ lệ vật (vertex shader): mặt nạ đứt nét bám theo vật khi nó đi, cỡ vết như nhau giữa các vật. */
export const SCALED_POSITION = /* glsl */ `position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz))`;

const COMMON = /* glsl */ `
uniform vec3 uLightDir, uLightColor, uShadowTint, uAmbient;
uniform float uKey, uKeyWrap, uKeyFill, uKeySpread, uKeyShade, uRoomGain, uShadowTexel, uTime, uShade, uDot;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform vec4 uShadowInfo;
uniform float uSun;
uniform vec3 uSunDir, uSunColor, uWinC, uWinU, uWinV, uWinN, uSunInfo;
uniform vec4 uWinBars;
uniform sampler2D uSunMap;
uniform mat4 uSunMatrix;
uniform float uLampCount;
uniform vec3 uLampPos[${MAX_LAMPS}], uLampDir[${MAX_LAMPS}], uLampColor[${MAX_LAMPS}];
uniform vec4 uLampCone[${MAX_LAMPS}];
uniform float uLampPeople[${MAX_LAMPS}];
uniform sampler2D uSpotMap0, uSpotMap1;
uniform mat4 uSpotMatrix[${MAX_LAMP_SHADOWS}];
uniform vec4 uSpotInfo[${MAX_LAMP_SHADOWS}];
#define CEL (abs(uShade - 1.0) < 0.5)
#define MANGA (uShade > 1.5)
// Mức ấm đều của đèn cục bộ trên da flat (FLAT_KEY), nhẹ hơn bậc thấp 0,4 của đồ để da không ngả vàng
#define LAMP_FLAT 0.35
// Mức ấm đều của đèn cục bộ trên vải, tóc của người thắp flat: cỡ trung bình hai bậc 0,4 / 0,85 của đồ, áo không tối đi
#define LAMP_EVEN 0.6
#define LAMP_KNEE 0.8
${POISSON}
${NOISE}
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 rgb2hsv(vec3 c){
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y), e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 hsv2rgb(vec3 c){ vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0); return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }
// Kiểu cel: hai tông, tông tối là tông sáng giảm nửa độ sáng HSV và lệch sắc một chút; bóng đổ cắt gắt như ranh tông.
vec3 celShade(vec3 base, float light, float shadowed){
  vec3 lit = base * uLightColor, h = rgb2hsv(lit);
  vec3 dark = hsv2rgb(vec3(fract(h.x - 0.02), h.y, h.z * 0.5));
  // shadowed đã pha ánh dội uKeyShade: cắt trên độ che thật rồi pha lại
  float raw = uKeyShade > 0.0 ? 1.0 - (1.0 - shadowed) / uKeyShade : 1.0;
  float k = smoothstep(0.32, 0.4, light) * (1.0 - (1.0 - smoothstep(0.35, 0.65, raw)) * uKeyShade);
  return mix(dark, lit, k);
}
// Lưới chấm xoay 45° theo màn hình, ô uDot điểm ảnh: độ phủ c dưới nửa là chấm, trên nửa là lỗ ở góc ô.
float screentone(float c){
  if (c < 0.002) return 0.0;
  if (c > 0.998) return 1.0;
  vec2 q = mat2(0.7071, -0.7071, 0.7071, 0.7071) * gl_FragCoord.xy / uDot;
  float aa = 0.7 / uDot;
  if (c < 0.5) return 1.0 - smoothstep(-aa, aa, length(fract(q) - 0.5) - sqrt(c / 3.14159));
  return smoothstep(-aa, aa, length(fract(q + 0.5) - 0.5) - sqrt((1.0 - c) / 3.14159));
}
// Đĩa Poisson xoay theo điểm ảnh: cùng khung là cùng ảnh, không đổi theo lần chạy.
mat2 diskRot(){ float a = hash12(gl_FragCoord.xy) * 6.2832; float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
bool outside(vec3 c){ return c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0; }
// Bóng đèn chính kiểu PCSS: tìm vật che, bóng loe theo khoảng cách vật che → mặt nhận, nên sát chân thì sắc, xa thì mềm.
// Vật che trong vùng tìm: số mẫu, độ sâu trung bình zb và độ sâu vật che gần mặt nhận nhất zn
float keyBlockers(vec3 c, mat2 R, float search, out float zb, out float zn){
  float bias = 0.02 / uShadowInfo.y, nb = 0.0;
  zb = 0.0;
  zn = 0.0;
  for (int i = 0; i < 16; i += 2) {
    float d = texture2D(uShadowMap, c.xy + R * PD[i] * search).r;
    if (d < c.z - bias) { zb += d; nb += 1.0; zn = max(zn, d); }
  }
  if (nb > 0.0) zb /= nb;
  return nb;
}
float keyShadow(vec3 wp, vec3 n, mat2 R){
  // mặt gần song song tia đèn (tường dưới đèn trần) đẩy ra xa hơn cho khỏi tự che trong vùng tìm vật che
  float side = 1.0 - abs(dot(n, uLightDir));
  // mặt đứng dò hẹp: vùng dò rộng của sàn với tới người đứng sát tường, in bóng ma lên tường
  float wide = mix(uShadowInfo.w, min(uShadowInfo.w, 10.0), smoothstep(0.6, 0.95, side)), search = wide * uShadowTexel;
  vec3 p = wp + n * (0.03 + 0.12 * side);
  vec3 c = (uShadowMatrix * vec4(p, 1.0)).xyz;
  if (outside(c)) return 1.0;
  float zb, zn;
  if (keyBlockers(c, R, search, zb, zn) == 0.0) return 1.0;
  // mặt đứng dưới vật nhô (tủ treo): đèn tấm rải khắp trần rọi xiên từ giữa phòng, dò lại ở điểm lùi vào phòng theo khoảng
  // cách tới vật che — sát dưới vật vẫn tối, xa xuống thì sáng lại
  float loose = 1.0;
#ifdef KEY_SPREAD
  // tăng dần theo độ đứng của mặt: mặt cong không có ranh bật/tắt
  float wv = uKeySpread * smoothstep(0.6, 0.95, side);
  if (wv > 0.0) {
    // dời theo vật che sát mặt nhận nhất (mặt kệ), không theo đồ cao hơn bày trên nó
    c = (uShadowMatrix * vec4(p + n * (c.z - zn) * uShadowInfo.y * wv, 1.0)).xyz;
    if (outside(c) || keyBlockers(c, R, search, zb, zn) == 0.0) return 1.0;
    // ánh xiên từ cả mảng trần: bóng xa vật che loe rộng hơn, không in sắc đáy từng món trên kệ
    loose = 1.0 + 3.0 * wv / uKeySpread;
  }
#endif
  float bias = 0.02 / uShadowInfo.y, dist = (c.z - zb) * uShadowInfo.y;
  float pen = clamp(dist * uShadowInfo.z * loose / uShadowInfo.x, 1.0, wide * loose) * uShadowTexel;
  // hai vòng đĩa lệch góc: 32 mẫu cho mép bóng rộng khỏi lấm tấm
  mat2 R2 = R * mat2(0.27, 0.96, -0.96, 0.27);
  float s = 0.0;
  for (int i = 0; i < 16; i++) {
    s += (c.z - bias > texture2D(uShadowMap, c.xy + R * PD[i] * pen).r) ? 0.0 : 1.0;
    s += (c.z - bias > texture2D(uShadowMap, c.xy + R2 * PD[i] * pen * 0.6).r) ? 0.0 : 1.0;
  }
  return 1.0 - (1.0 - s / 32.0) * uKeyShade;
}
float sunShadow(vec3 wp, vec3 n, mat2 R){
  vec3 c = (uSunMatrix * vec4(wp + n * (0.02 + 0.05 * (1.0 - abs(dot(n, uSunDir)))), 1.0)).xyz;
  if (outside(c)) return 1.0;
  float bias = 0.015 / uSunInfo.y, s = 0.0;
  for (int i = 0; i < 16; i += 2) s += (c.z - bias > texture2D(uSunMap, c.xy + R * PD[i] * 1.2 * uSunInfo.x).r) ? 0.0 : 1.0;
  return s / 8.0;
}
float linz(float d, vec3 info){ float z = d * 2.0 - 1.0; return 2.0 * info.x * info.y / (info.y + info.x - z * (info.y - info.x)); }
// Bóng đèn chiếu: lệch theo pháp tuyến và lệch sâu theo cỡ một ô bản đồ ở chỗ điểm nhận (info.w nhân độ sâu) — đèn nón
// rộng thì ô to, lệch cố định không đủ nên mặt tự che lấm tấm; 16 mẫu đĩa xoay theo điểm ảnh cho mép bóng mềm không lốm đốm.
float spotShadowIn(sampler2D map, mat4 M, vec4 info, vec3 wp, vec3 n, mat2 R){
  vec4 s0 = M * vec4(wp, 1.0);
  if (s0.w <= 0.0) return 1.0;
  float tex = s0.w * info.w;
  vec4 sc = M * vec4(wp + n * max(0.02, 1.5 * tex), 1.0);
  if (sc.w <= 0.0) return 1.0;
  vec3 c = sc.xyz / sc.w;
  if (outside(c)) return 1.0;
  float z = linz(c.z, info.xyz) - max(0.025, 0.5 * tex), s = 0.0;
  for (int i = 0; i < 16; i++) s += (z > linz(texture2D(map, c.xy + R * PD[i] * 1.5 * info.z).r, info.xyz)) ? 0.0 : 1.0;
  return s / 16.0;
}
// Nắng qua cửa sổ: lần tia về phía mặt trời tới mặt phẳng cửa, chỉ sáng khi tia lọt qua ô kính.
float sunThrough(vec3 wp){
  float dn = dot(uSunDir, uWinN);
  if (dn > -0.02) return 0.0;
  float s = dot(uWinC - wp, uWinN) / dn;
  if (s <= 0.0) return 0.0;
  vec3 h = wp + uSunDir * s - uWinC;
  vec2 q = vec2(dot(h, uWinU), dot(h, uWinV));
  if (abs(q.x) > 1.0 || abs(q.y) > 1.0) return 0.0;
  vec2 g = fract((q * 0.5 + 0.5) * uWinBars.xy);
  g = min(g, 1.0 - g);
  return step(uWinBars.z, g.x) * step(uWinBars.w, g.y);
}
// Ba dải sáng cứng; nhiễu thế giới đẩy ngưỡng lệch đi nên ranh dải loang như vết cọ.
vec3 nprShade(vec3 base, vec3 N, vec3 wp, float stipple, float scale, float soft){
  mat2 R = diskRot();
  float noise = vnoise(wp * scale) * 0.62 + vnoise(wp * scale * 2.7 + 11.0) * 0.38;
  float light = 0.0, shadowed = 1.0, facing = 0.0;
  #ifdef FLAT_KEY
  light = facing = uKey;
  #else
  if (uKey > 0.0) {
    float ndl = clamp((dot(N, uLightDir) + uKeyWrap) / (1.0 + uKeyWrap) * 1.15, 0.0, 1.0);
    facing = ndl * uKey;
    // trong nhà mặt quay khỏi đèn vẫn có ánh dội uKeyFill, chỉ bóng đổ mới về dải tối
    float lam = max(ndl, uKeyFill);
    if (lam > 0.0) {
      light = lam * uKey;
      shadowed = keyShadow(wp, N, R);
    }
  }
  #endif
  float shade = light + (noise - 0.5) * stipple;
  vec3 mid = base * mix(uShadowTint, vec3(1.0), mix(0.66, 0.8, soft));
  vec3 dark = mix(base * uShadowTint, mid, soft * uKey);
  vec3 lit = base * uLightColor;
  vec3 c = mix(dark, mix(mid, lit, step(0.46, shade)), step(0.16, shade));
  c = mix(c, lit * 1.14, step(0.9, shade) * step(0.2, stipple));
  // bóng đổ không chia dải: mép loe mềm liền, không thành mảng sắc
  c = mix(dark, c, shadowed);
  if (CEL) c = celShade(base, light, shadowed);
  float cover = 0.0;
  if (MANGA) {
    // màu phẳng; mặt quay khỏi đèn (cả trần) và bóng đổ là độ phủ chấm, không tối màu nền, nên trần không đen kịt
    float occ = uKeyShade > 0.0 ? (1.0 - shadowed) / uKeyShade : 0.0;
    // đèn tấm rộng (uKeyWrap) rọi xiên vào mặt đứng: đầu che thân từ trên không thành chấm, bóng trên sàn và gầm bàn vẫn có
    float side = mix(1.0, smoothstep(0.35, 0.8, abs(dot(N, uLightDir))), min(uKeyWrap, 1.0));
    cover = max((1.0 - smoothstep(0.2, 0.26, facing)) * 0.3, (0.3 * smoothstep(0.25, 0.4, occ) + 0.3 * smoothstep(0.75, 0.95, occ)) * side);
    c = base * uLightColor;
  }
  c += uAmbient * base * (0.5 + 0.5 * N.y) * 0.16;
  c *= uRoomGain;
  float bright = 0.0;
  if (uSun > 0.0) {
    float sl = clamp(dot(N, uSunDir) * 1.3, 0.0, 1.0) * sunThrough(wp) * uSun;
    if (sl > 0.0 && uSunInfo.z > 0.5) sl *= sunShadow(wp, N, R);
    bright = step(0.35, sl + (noise - 0.5) * 0.2 * step(uShade, 0.5));
    c = mix(c, max(c, base * uSunColor), bright);
  }
  vec3 lampAdd = vec3(0.0);
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    if (float(i) >= uLampCount) break;
    vec3 d = uLampPos[i] - wp;
    float r = length(d);
    vec3 l = d / r;
    vec4 cn = uLampCone[i];
    float reach = smoothstep(cn.x, cn.y, dot(-l, uLampDir[i])) * (1.0 - smoothstep(cn.z * 0.7, cn.z, r));
    // người (vải, tóc, da): thắp theo uLampPeople (LampPeople); flat như da, không bậc — dải của từng đèn chồng lên ba dải đèn
    // trần thành sọc lệch nhau trên ống tay
    #ifdef FLAT_KEY
    bool even = true;
    #else
    bool even = false;
    #endif
    #ifdef PERSON
    float pm = uLampPeople[i];
    if (pm < 0.5) continue;
    even = even || pm < 1.5;
    #endif
    if (even) {
      // ấm lên đều theo nón và tầm đèn, không theo hướng mặt, không bóng đổ, không bậc — mặt cong không bị vạch chéo
      float k = reach;
      if (k <= 0.0) continue;
      #ifdef FLAT_KEY
      lampAdd += base * uLampColor[i] * (LAMP_FLAT * k);
      #else
      lampAdd += base * uLampColor[i] * (LAMP_EVEN * k);
      #endif
      bright = max(bright, smoothstep(0.14, 0.18, k) * step(0.05, max(uLampColor[i].r, max(uLampColor[i].g, uLampColor[i].b))));
      continue;
    }
    float k = max(dot(N, l), 0.0) * reach;
    if (k <= 0.0) continue;
    if (cn.w > 0.5) k *= spotShadowIn(uSpotMap1, uSpotMatrix[1], uSpotInfo[1], wp, N, R);
    else if (cn.w > -0.5) k *= spotShadowIn(uSpotMap0, uSpotMatrix[0], uSpotInfo[0], wp, N, R);
    lampAdd += base * uLampColor[i] * (0.4 * smoothstep(0.14, 0.18, k) + 0.45 * smoothstep(0.48, 0.52, k));
    bright = max(bright, smoothstep(0.14, 0.18, k) * step(0.05, max(uLampColor[i].r, max(uLampColor[i].g, uLampColor[i].b))));
  }
  // đồ gần trắng (áo trắng, khăn bàn) dưới đèn cục bộ: cả ba kênh chạm trần là cháy thành mảng phẳng, mất dải. Phần trên
  // ngưỡng LAMP_KNEE tăng chậm dần tới 1, không tối hơn màu trước khi có đèn. Đồ màu đậm (tường cam) chỉ một kênh chạm
  // trần, vẫn còn dải, nên cộng nguyên như cũ: nén cả nó thì kênh đỏ lùi một mình và màu ngả vàng
  vec3 lx = c + lampAdd;
  vec3 lk = LAMP_KNEE + (1.0 - LAMP_KNEE) * (1.0 - exp(-(lx - LAMP_KNEE) / (1.0 - LAMP_KNEE)));
  float white = smoothstep(0.7, 0.85, min(base.r, min(base.g, base.b)));
  c = max(c, mix(lx, mix(lx, lk, step(LAMP_KNEE, lx)), white));
  if (MANGA) {
    // chấm là tông tối cùng sắc của chính màu ấy; đèn cục bộ và nắng xoá chấm
    vec3 h = rgb2hsv(c);
    c = mix(c, hsv2rgb(vec3(h.x, min(1.0, h.y * 1.15), h.z * 0.5)), screentone(cover * (1.0 - bright)));
  }
  return c;
}
`;

const VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vNormal;
#ifdef USE_MAP
varying vec2 vUv;
#endif
#ifdef MAP_MATRIX
uniform mat3 uMapMatrix;
#endif
#ifdef USE_TINT
attribute vec3 tint;
varying vec3 vTint;
#endif
#ifdef HAIR
attribute vec4 hairFlow;
attribute float hairGrey;
varying vec4 vHairFlow;
varying float vHairGrey;
#endif
#ifdef FABRIC
attribute vec4 fabric;
varying vec4 vFabric;
#endif
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  #ifdef USE_TINT
    vTint = tint;
  #endif
  #ifdef HAIR
    vHairFlow = hairFlow;
    vHairGrey = hairGrey;
  #endif
  #ifdef FABRIC
    vFabric = fabric;
  #endif
  #ifdef MAP_MATRIX
    vUv = (uMapMatrix * vec3(uv, 1.0)).xy;
  #elif defined(USE_MAP)
    vUv = uv;
  #endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

// Bề mặt tóc dựng khối (docs/12-trang-phuc-3d.md#bề-mặt-tóc): vHairFlow = (hướng quanh khối, 0 ở ngọn → 1 ở chân sợi,
// số sợi một vòng), vHairGrey = độ dồn bạc. Nét nhỏ hơn vài điểm ảnh thì nhạt dần về màu trung bình, nên khung rộng không
// lấm tấm.
const HAIR_GLSL = /* glsl */ `
uniform vec2 uHair;
uniform vec3 uGreyColor;
varying vec4 vHairFlow;
varying float vHairGrey;
float hairHash(float n){ return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
// Một lớp nét sợi: ô thứ i có nét với xác suất keep, mọc từ ngọn (hay chân) dài len, thon dần; px là số ô mỗi điểm ảnh
float hairStrokes(float x, float along, float px, float seed, float width, float keep){
  float i = floor(x), f = fract(x);
  if (hairHash(i + seed) > keep) return 0.0;
  float c0 = 0.25 + 0.5 * hairHash(i * 1.7 + seed + 3.1);
  float len = 0.22 + 0.5 * hairHash(i * 3.1 + seed + 1.3);
  float t = hairHash(i * 2.3 + seed + 7.7) < 0.7 ? along : 1.0 - along;
  float rem = 1.0 - t / len;
  if (rem <= 0.0) return 0.0;
  float w = width * pow(rem, 0.6);
  float aa = max(px, 1e-4);
  return (1.0 - smoothstep(w - aa, w + aa, abs(f - c0))) * min(1.0, w / aa);
}
// Khúc sợi rải dọc sợi: mỗi ô chia khúc lệch nhau, khúc có nét với xác suất keep, thon nhọn hai đầu
float hairBits(float x, float along, float px, float seed, float width, float keep){
  float i = floor(x), f = fract(x);
  float sg = along * 2.2 + hairHash(i + seed), j = floor(sg), fs = fract(sg);
  if (hairHash(i * 1.31 + 17.0 * j + seed) > keep) return 0.0;
  float c0 = 0.2 + 0.6 * hairHash(i * 2.7 + 5.0 * j + seed);
  float w = width * smoothstep(0.0, 0.35, fs) * smoothstep(1.0, 0.65, fs);
  float aa = max(px, 1e-4);
  return (1.0 - smoothstep(w - aa, w + aa, abs(f - c0))) * min(1.0, w / aa);
}
vec3 hairSurface(vec3 base){
  float n = abs(vHairFlow.w);
  float ang = atan(vHairFlow.y, vHairFlow.x) / 6.2831853 + 0.5;
  float x = ang * n;
  // atan nhảy ở ±π: lấy cả đạo hàm của bản xoay nửa vòng
  float px = min(fwidth(x), fwidth(fract(ang + 0.5) * n));
  float along = vHairFlow.z;
  vec3 c = base;
  if (uHair.y > 0.0 && n > 0.0) {
    float p = pow(uHair.y, mix(1.8, 0.5, clamp(vHairGrey, 0.0, 1.0)));
    // lọn bạc nhiều ít khác nhau, đổi chậm quanh khối
    float xl = x / 3.0, il = floor(xl);
    float lock = mix(hairHash(il + 91.0), hairHash(il + 92.0), smoothstep(0.0, 1.0, fract(xl))) - 0.5;
    p = clamp(p + 0.6 * lock * p * (1.0 - p), 0.0, 1.0);
    // nền pha về màu bạc theo tỉ lệ; sợi bạc sáng hơn nền, sợi còn màu tối hơn nền, chênh nhẹ
    c = mix(base, uGreyColor, p);
    float fade = 1.0 - smoothstep(0.1, 0.25, px * 2.0);
    if (fade > 0.0) {
      float hi = hairBits(x * 2.0, along, px * 2.0, 3.0, 0.09, 0.1 + 0.5 * p);
      float lo = hairBits(x * 2.0 + 0.5, along, px * 2.0, 29.0, 0.09, 0.1 + 0.5 * (1.0 - p));
      c = mix(c, mix(c, uGreyColor, 0.4), hi * fade);
      c = mix(c, mix(c, base, 0.4), lo * fade);
    }
  }
  if (uHair.x > 0.0 && vHairFlow.w > 0.0) {
    float lines = hairStrokes(x, along, px, 0.0, 0.09, 0.6) * (1.0 - smoothstep(0.12, 0.3, px));
    lines = max(lines, 0.7 * hairStrokes(x * 2.5, along, px * 2.5, 19.0, 0.08, 0.45) * (1.0 - smoothstep(0.12, 0.3, px * 2.5)));
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    vec3 ink = mix(c + (1.0 - c) * 0.24, c * 0.66, smoothstep(0.2, 0.36, l));
    c = mix(c, ink, uHair.x * lines);
  }
  return c;
}
`;

// Vân vải (docs/12-trang-phuc-3d.md#vân-vải): vFabric = (cos, sin của góc quanh khối, px dọc xuống, px mỗi radian); px mỗi
// radian âm là ống tay (không có trước sau), (0, 0) là tắt. Vân nhỏ dưới vài điểm ảnh nhạt dần về màu trung bình.
const FABRIC_GLSL = /* glsl */ `
uniform vec4 uFab;
uniform vec4 uFabCable;
uniform vec4 uFabCols;
uniform vec3 uFabA, uFabB;
varying vec4 vFabric;
float fabHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Ống kín (thân, tay áo) quấn đủ số ô quanh vòng để chỗ nối ±π không lệch vân; tấm hở giữ ô cạnh S
float fabWrap(float sc, float S){ return sc < 500.0 ? 6.2831853 * sc / max(1.0, floor(6.2831853 * sc / S + 0.5)) : S; }
// Một lớp hoa: ô cạnh 1, bông năm cánh bán kính r lệch trong ô; trả (độ phủ cánh, độ phủ nhuỵ)
vec2 fabFlower(vec2 q, float seed, float r, float aa){
  vec2 cell = floor(q), f = fract(q) - 0.5;
  if (fabHash(cell + seed) > uFab.y) return vec2(0.0);
  vec2 c0 = (vec2(fabHash(cell + seed + 3.1), fabHash(cell + seed + 7.7)) - 0.5) * (0.9 - 2.0 * r);
  float rr = r * (0.8 + 0.4 * fabHash(cell + seed + 1.9));
  vec2 d = f - c0;
  float th = atan(d.y, d.x) + 6.2831853 * fabHash(cell + seed + 5.3);
  float l = length(d);
  float edge = rr * (0.5 + 0.5 * pow(abs(cos(2.5 * th)), 0.8));
  return vec2(1.0 - smoothstep(edge - aa, edge + aa, l), 1.0 - smoothstep(0.28 * rr - aa, 0.28 * rr + aa, l));
}
// Lá nhỏ: elip dẹt xoay ngẫu nhiên, lệch trong ô
float fabLeaf(vec2 q, float seed, float r, float aa){
  vec2 cell = floor(q), f = fract(q) - 0.5;
  if (fabHash(cell + seed) > uFab.y) return 0.0;
  vec2 c0 = (vec2(fabHash(cell + seed + 2.3), fabHash(cell + seed + 4.1)) - 0.5) * (0.9 - 2.0 * r);
  float a = 6.2831853 * fabHash(cell + seed + 8.9);
  vec2 d = mat2(cos(a), -sin(a), sin(a), cos(a)) * (f - c0);
  float l = length(d / vec2(r, 0.45 * r));
  return 1.0 - smoothstep(1.0 - aa / r, 1.0 + aa / r, l);
}
// Hai sợi thừng vặn quanh nhau trong dải ngang x (bề ngang dải là 1), dọc y (một vòng vặn là 1): độ cao vân 0..1
float fabCable(float x, float y, float aa){
  float s1 = 0.2 * sin(6.2831853 * y);
  float w = 0.3;
  float h1 = 1.0 - smoothstep(w * 0.35, w + aa, abs(x - s1));
  float h2 = 1.0 - smoothstep(w * 0.35, w + aa, abs(x + s1));
  float top = cos(6.2831853 * y) > 0.0 ? h1 : h2;
  float under = cos(6.2831853 * y) > 0.0 ? h2 : h1;
  float h = max(top, 0.55 * under);
  // rãnh hai mép dải
  return h * (1.0 - smoothstep(0.42, 0.5, abs(x)));
}
vec3 fabricSurface(vec3 base){
  if (dot(vFabric.xy, vFabric.xy) < 0.25) return base;
  float sc = abs(vFabric.w);
  float ang = atan(vFabric.y, vFabric.x);
  float u = ang * sc, v = vFabric.z;
  // atan nhảy ở ±π: lấy cả đạo hàm của bản xoay nửa vòng
  float u2 = fract(ang / 6.2831853 + 1.0) * 6.2831853 * sc;
  float px = max(min(fwidth(u), fwidth(u2)), fwidth(v));
  float S = uFab.x;
  if (uFab.w < 0.5) {
    // hoa nhí: hai lớp hoa lệch nửa ô, một lớp lá
    // tính từ chỗ nối sau lưng: biên ô trùng chỗ nối
    float uw = (ang + 3.14159265) * sc;
    vec2 q = vec2(uw / fabWrap(sc, S), v / S);
    float aa = px / S;
    vec2 f1 = fabFlower(q, 0.0, 0.3, aa);
    vec2 f2 = fabFlower(vec2(uw / fabWrap(sc, S / 1.35), v * 1.35 / S + 0.5), 11.0, 0.26, aa * 1.35);
    float lf = fabLeaf(vec2(uw / fabWrap(sc, S / 1.15), v * 1.15 / S + 0.7), 23.0, 0.32, aa * 1.15);
    vec3 c = mix(base, uFabB, lf * 0.85);
    c = mix(c, uFabA, max(f1.x, f2.x * 0.9));
    c = mix(c, uFabB, max(f1.y, f2.y));
    vec3 avg = mix(mix(base, uFabB, uFab.y * 0.12), uFabA, uFab.y * 0.26);
    return mix(avg, c, 1.0 - smoothstep(0.08, 0.2, aa));
  }
  float shade = 0.0;
  float k = uFab.z;
  if (uFab.w < 1.5 && vFabric.w > 0.0) {
    // thừng vặn: dải gần nhất trong các dải lật qua trục, cả trước lẫn sau; đo theo bề ngang thật của hàng
    // (độ dài (cos, sin) là 0.5 + 0.5 · tỉ số px mỗi radian của hàng trên của cả khối), nhạt dần ở hàng hẹp sát cổ
    float rho = 2.0 * length(vFabric.xy) - 1.0;
    float au = abs(u) * rho;
    float back = 3.14159265 * sc * rho - au;
    float best = 1e9, x = 0.0;
    for (int i = 0; i < 4; i++) {
      float c = uFabCols[i];
      if (c < 0.0) continue;
      float d = au - c;
      if (abs(d) < abs(best)) best = d;
      if (uFabCable.z > 0.5) { float e = back - c; if (abs(e) < abs(best)) best = e; }
    }
    x = best / S;
    float aa = px / S;
    float fade = (1.0 - smoothstep(0.08, 0.2, aa)) * smoothstep(0.55, 0.75, rho);
    if (abs(x) < 0.5) {
      float h = fabCable(x, v / uFabCable.x, aa);
      // nửa sáng nửa tối quanh độ cao trung bình: vân không đổi màu trung bình
      shade = (h - 0.45) * fade;
      return base * (1.0 + k * shade);
    }
  }
  float R = uFab.w < 1.5 ? uFabCable.y : S;
  if (R > 0.0) {
    R = fabWrap(sc, R);
    float aa = px / R;
    float fade = 1.0 - smoothstep(0.2, 0.45, aa);
    shade = 0.5 * cos(6.2831853 * u / R) * fade;
  }
  return base * (1.0 + k * shade);
}
`;

// Ra màu nhân sẵn alpha (`premultipliedAlpha`): vật đục có `uOpacity` 1 là như cũ.
const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uStipple, uStippleScale, uEmissive, uSoft, uOpacity, uGlow;
varying vec3 vWorldPos;
varying vec3 vNormal;
#ifdef USE_MAP
uniform sampler2D uMap;
varying vec2 vUv;
#endif
#ifdef USE_TINT
varying vec3 vTint;
#endif
#ifdef HAIR
${HAIR_GLSL}
#endif
#ifdef FABRIC
${FABRIC_GLSL}
#endif
${COMMON}
void main(){
  vec3 N = normalize(vNormal);
  #ifdef DOUBLE_SIDED
    N = gl_FrontFacing ? N : -N;
  #endif
  vec3 base = uColor;
  #ifdef USE_TINT
    base *= vTint;
  #endif
  #ifdef HAIR
    base = hairSurface(base);
  #endif
  #ifdef FABRIC
    base = fabricSurface(base);
  #endif
  float a = uOpacity;
  #ifdef USE_MAP
    vec4 tex = texture2D(uMap, vUv);
    #if defined(MAP_BLEND)
      // texture nhân sẵn alpha: màu vẫn nhân sẵn qua mọi phép đổ sáng (đều tuyến tính theo base)
      base *= tex.rgb;
      a *= tex.a;
    #elif defined(MAP_CUT)
      if (tex.a < 0.5) discard;
      base *= tex.rgb / tex.a;
    #else
      base *= tex.rgb;
    #endif
  #endif
  vec3 c = nprShade(base, N, vWorldPos, uStipple, uStippleScale, uSoft);
  c = mix(c, base * 1.08, uEmissive);
  c = mix(c, base, uGlow);
  #ifdef MAP_BLEND
    gl_FragColor = vec4(c * uOpacity, a);
  #else
    gl_FragColor = vec4(c * a, a);
  #endif
}
`;

const cache = new Map<string, THREE.ShaderMaterial>();

export interface NprOptions {
  color?: THREE.ColorRepresentation;
  stipple?: number;
  stippleScale?: number;
  soft?: number;
  emissive?: number;
  doubleSided?: boolean;
  /** Mặt đứng nhận ánh xiên của đèn tấm trần dưới vật nhô (`CeilingLight.spread`): vỏ phòng, đồ đạc (`Batch` bật sẵn); người tắt */
  spread?: boolean;
  /** Không nhận dải tối và bóng đổ của đèn chính, chỉ sáng đều theo cường độ đèn; đèn cục bộ cũng chỉ ấm lên đều theo nón và tầm (`LAMP_FLAT`): da mặt người */
  flat?: boolean;
  /** Nét bóng dáng dày bao nhiêu (three) — hậu kỳ dò từ mặt nạ vật thay vỏ ngược, cho khối hở nằm sát khối khác như tóc */
  ink?: number;
  /** Cùng tham số khác `group` là hai vật liệu: nét bóng dáng hậu kỳ coi là hai vật, có nét chỗ chồng nhau */
  group?: string;
  /** Màu từng đỉnh: thuộc tính `tint` của lưới nhân vào `color`; hai màu trên một vật mà chỗ giáp không có nét */
  tint?: boolean;
  /** Bề mặt tóc dựng khối: vân sợi, sợi bạc theo thuộc tính `hairFlow`, `hairGrey` của lưới (`sculptHair`) */
  hair?: { strands: number; grey: number; greyColor: string };
  /** Vân vải theo thuộc tính `fabric` của lưới (`fabricLook`); lưới nào dùng vật liệu này cũng phải có thuộc tính ấy */
  fabric?: FabricLook;
}

/** Vân vải đã đủ số (`fabricLook` của `garment.ts`): mọi trường là số, màu đã tính, để làm khoá cache */
export interface FabricLook {
  kind: 'floral' | 'cable' | 'rib';
  size: number;
  density: number;
  strength: number;
  color: string;
  color2: string;
  cables: number[];
  twist: number;
  rib: number;
  back: boolean;
}

const FABRIC_KIND = { floral: 0, cable: 1, rib: 2 } as const;

const fabricUniforms = (f: FabricLook) => ({
  uFab: { value: new THREE.Vector4(f.size, f.density, f.strength, FABRIC_KIND[f.kind]) },
  uFabCable: { value: new THREE.Vector4(f.twist, f.rib, f.back ? 1 : 0, 0) },
  uFabCols: { value: new THREE.Vector4(...[0, 1, 2, 3].map((i) => f.cables[i] ?? -1)) },
  uFabA: { value: new THREE.Color(f.color) },
  uFabB: { value: new THREE.Color(f.color2) },
});

function shaded(defines: Record<string, string>, side: THREE.Side, own: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, defines, side, premultipliedAlpha: true, uniforms: { ...G, ...own } });
}

const ownUniforms = (o: NprOptions & { opacity?: number; glow?: number }) => ({
  uColor: { value: new THREE.Color(o.color ?? '#ffffff') },
  uStipple: { value: o.stipple ?? 0.12 },
  uStippleScale: { value: o.stippleScale ?? 2.2 },
  uEmissive: { value: o.emissive ?? 0 },
  uSoft: { value: o.soft ?? 0 },
  uOpacity: { value: o.opacity ?? 1 },
  uGlow: { value: o.glow ?? 0 },
});

/** Vật liệu toon: `color`, `stipple` độ loang, `stippleScale` cỡ vết, `soft` 1 là hai tông như bóng của nhân vật; `doubleSided` vẽ cả mặt sau. */
export function npr(o: NprOptions = {}): THREE.ShaderMaterial {
  const key = JSON.stringify(o);
  const hit = cache.get(key);
  if (hit) return hit;
  const defines: Record<string, string> = { ...(o.doubleSided ? { DOUBLE_SIDED: '' } : {}), ...(o.spread ? { KEY_SPREAD: '' } : {}), ...(o.flat ? { FLAT_KEY: '' } : {}), ...(o.tint ? { USE_TINT: '' } : {}), ...(o.hair ? { HAIR: '' } : {}), ...(o.fabric ? { FABRIC: '' } : {}) };
  const h = o.hair;
  const m = shaded(defines, o.doubleSided ? THREE.DoubleSide : THREE.FrontSide, {
    ...ownUniforms(o),
    ...(h && { uHair: { value: new THREE.Vector2(h.strands, h.grey) }, uGreyColor: { value: new THREE.Color(h.greyColor) } }),
    ...(o.fabric && fabricUniforms(o.fabric)),
  });
  if (o.ink) m.userData.ink = o.ink;
  // nét bóng dáng hậu kỳ coi hai vật liệu chỉ khác `doubleSided` là một: tay áo loe hai mặt liền vai thân áo
  if (o.ink) m.userData.inkKey = JSON.stringify({ ...o, doubleSided: undefined });
  cache.set(key, m);
  return m;
}

/** Mặt có nội dung: texture nhận cùng dải sáng, bóng, bóng tiếp xúc như mọi mặt `npr`, hay tự sáng như màn hình. */
export interface SurfaceOptions {
  /** Texture màu, nhân với `color`. `canvasTexture` của package hay ảnh đã nạp xong. */
  map?: THREE.Texture | null;
  color?: THREE.ColorRepresentation;
  /** 0 nhận đèn như mặt khác; 1 tự sáng đúng màu texture (màn hình, TV), đọc được cả trong phòng tối */
  glow?: number;
  /** `opaque` bỏ alpha; `cut` bỏ điểm alpha dưới 0,5 (nhãn cắt hình, vẫn ghi độ sâu); `blend` hoà theo alpha, không ghi độ sâu */
  alpha?: 'opaque' | 'cut' | 'blend';
  opacity?: number;
  stipple?: number;
  stippleScale?: number;
  soft?: number;
  /** Mặt vẽ: `back` cho mặt sau giấy dùng chung lưới với mặt trước */
  side?: 'front' | 'back' | 'double';
  /** Như `NprOptions.flat`: hình in trên da mặt, da thân */
  flat?: boolean;
  /** Đẩy độ sâu về phía camera để decal nằm sát mặt khác không giành điểm ảnh với mặt ấy. Mặc định có khi có `map`. */
  offset?: boolean;
  /** Ma trận UV của `map`, dùng chung object nên đổi tại chỗ là ăn ngay (`texture.matrix` với `matrixAutoUpdate = false`) */
  uvMatrix?: THREE.Matrix3;
}

/** Vật liệu mặt có nội dung (decal, màn hình, trang giấy). Không cache: mỗi texture một vật liệu, uniform chung `G` vẫn dùng chung. */
export function surface(o: SurfaceOptions = {}): THREE.ShaderMaterial {
  const alpha = o.alpha ?? 'opaque';
  const defines: Record<string, string> = {};
  if (o.map) defines.USE_MAP = '';
  if (o.map && alpha === 'blend') defines.MAP_BLEND = '';
  if (o.map && alpha === 'cut') defines.MAP_CUT = '';
  if (o.side && o.side !== 'front') defines.DOUBLE_SIDED = '';
  if (o.flat) defines.FLAT_KEY = '';
  if (o.map && o.uvMatrix) defines.MAP_MATRIX = '';
  const side = o.side === 'back' ? THREE.BackSide : o.side === 'double' ? THREE.DoubleSide : THREE.FrontSide;
  const m = shaded(defines, side, { ...ownUniforms({ stipple: 0.06, ...o }), uMap: { value: o.map ?? null }, ...(o.map && o.uvMatrix ? { uMapMatrix: { value: o.uvMatrix } } : {}) });
  m.transparent = alpha === 'blend' || (o.opacity ?? 1) < 1;
  m.depthWrite = alpha !== 'blend';
  if (o.offset ?? !!o.map) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -1;
    m.polygonOffsetUnits = -4;
  }
  return m;
}

const persons = new WeakMap<THREE.Material, THREE.ShaderMaterial>();
/**
 * Bản `PERSON` của một vật liệu `npr`/`surface` cho lưới của người: đèn cục bộ thắp theo `LampPeople`, không theo bậc của
 * đồ đạc. Chung uniform với bản gốc; vật liệu khác (vỏ nét viền) trả nguyên.
 */
export function personMaterial(m: THREE.Material): THREE.Material {
  const s = m as THREE.ShaderMaterial;
  if (!s.isShaderMaterial || !s.uniforms?.uLampPeople || s.defines?.PERSON !== undefined) return m;
  let p = persons.get(m);
  if (!p) {
    p = new THREE.ShaderMaterial({ vertexShader: s.vertexShader, fragmentShader: s.fragmentShader, defines: { ...s.defines, PERSON: '' }, side: s.side, premultipliedAlpha: s.premultipliedAlpha, uniforms: s.uniforms });
    Object.assign(p, { transparent: s.transparent, depthWrite: s.depthWrite, polygonOffset: s.polygonOffset, polygonOffsetFactor: s.polygonOffsetFactor, polygonOffsetUnits: s.polygonOffsetUnits });
    p.userData = { ...s.userData };
    persons.set(m, p);
  }
  return p;
}

/** Bản riêng của một vật liệu `npr`/`surface` (đổi `uOpacity`, `uColor` cho một vật mà không đụng vật khác); uniform chung `G` vẫn dùng chung. */
export function unshare(m: THREE.ShaderMaterial): THREE.ShaderMaterial {
  const own: Record<string, THREE.IUniform> = {};
  for (const [k, u] of Object.entries(m.uniforms)) {
    if (k in G) continue;
    const v = u.value as { clone?: () => unknown; isTexture?: boolean } | null;
    own[k] = { value: v && typeof v.clone === 'function' && !v.isTexture ? v.clone() : v };
  }
  const c = shaded({ ...(m.defines as Record<string, string>) }, m.side, own);
  c.transparent = m.transparent;
  c.depthWrite = m.depthWrite;
  c.polygonOffset = m.polygonOffset;
  c.polygonOffsetFactor = m.polygonOffsetFactor;
  c.polygonOffsetUnits = m.polygonOffsetUnits;
  c.userData = { ...m.userData };
  return c;
}

/** Vỏ ngược cho nét viền dày của nhân vật: mặt sau đẩy ra theo pháp tuyến. */
export function hullMaterial(width = 0.03, color: THREE.ColorRepresentation = '#1a1716', push = 0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { uW: { value: width }, uPush: { value: push }, uColor: { value: new THREE.Color(color) }, uShade: G.uShade },
    // `push` lùi vỏ ra xa máy dọc tia nhìn (chỗ trên hình giữ nguyên): vỏ không lòi qua mặt lõm của chính vật trong khoảng ấy
    vertexShader: /* glsl */ `
      uniform float uW, uPush;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec3 n = normalize(mat3(modelMatrix) * normal);
        vec3 p = wp.xyz + n * uW;
        gl_Position = projectionMatrix * viewMatrix * vec4(p + normalize(p - cameraPosition) * uPush, 1.0);
      }`,
    // kiểu cel chỉ có nét hậu kỳ
    fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uShade; void main(){ if (abs(uShade - 1.0) < 0.5) discard; gl_FragColor = vec4(uColor, 1.0); }`,
  });
}

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w;
}`;
export const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith, uHorizon, uLow;
varying vec3 vDir;
void main(){
  float h = vDir.y;
  vec3 c = mix(uHorizon, uZenith, smoothstep(0.0, 0.75, h));
  c = mix(c, uLow, smoothstep(0.0, -0.6, h));
  gl_FragColor = vec4(c, 1.0);
}`;

interface Palette { dir: Vec3; light: Vec3; ceil: Vec3; gain: number; sun: number; tint: Vec3; room: Vec3; amb: Vec3; lamp: number; zen: string; hor: string; low: string }

/**
 * Giờ trong ngày (three): `dir`/`light` hướng và màu mặt trời (ngoài trời là đèn chính; trong nhà chỉ lấy độ cao cho nắng qua
 * cửa sổ), `ceil` màu đèn trần (đen là tắt), `gain` độ sáng chung trong nhà, `sun` cường độ nắng qua cửa, `tint` màu bóng ngoài trời, `room` màu bóng trong nhà
 * (xám thật, không pha xanh trời), `amb` môi trường, `lamp` vật
 * `userData.lamp` sáng, ba tông trời.
 */
export const PALETTES = {
  day: { dir: [0.3, 0.8, 0.55], light: [1.05, 1.0, 0.92], ceil: [1.02, 1.0, 0.97], gain: 1, sun: 1, tint: [0.46, 0.5, 0.74], room: [0.6, 0.61, 0.66], amb: [0.55, 0.68, 0.95], lamp: 0, zen: '#5b95dc', hor: '#d4e8f3', low: '#a9c7dc' },
  evening: { dir: [0.75, 0.42, 0.35], light: [1.12, 0.84, 0.62], ceil: [1.04, 0.96, 0.88], gain: 1, sun: 1, tint: [0.42, 0.36, 0.62], room: [0.6, 0.55, 0.62], amb: [0.7, 0.5, 0.7], lamp: 1, zen: '#3d4f8f', hor: '#f2b27c', low: '#8c6a8c' },
  /** 18:30: ngoài trời đã tối, đèn tầng còn bật */
  dusk: { dir: [0.6, 0.3, 0.5], light: [0.66, 0.6, 0.82], ceil: [1.0, 0.97, 0.92], gain: 0.95, sun: 0, tint: [0.38, 0.38, 0.6], room: [0.55, 0.55, 0.63], amb: [0.45, 0.42, 0.72], lamp: 1, zen: '#1c2446', hor: '#7a5a78', low: '#2a2f4a' },
  /** Sau giờ làm: đèn trần tắt, chỉ còn đèn cục bộ */
  night: { dir: [0.2, 0.85, 0.4], light: [0.42, 0.48, 0.7], ceil: [0, 0, 0], gain: 1, sun: 0, tint: [0.25, 0.28, 0.44], room: [0.34, 0.36, 0.44], amb: [0.3, 0.36, 0.62], lamp: 1, zen: '#0b1024', hor: '#1d2546', low: '#121829' },
  /** Phòng họp 17:30: trời ngoài sập tối, đèn trần dịu, bóng sâu */
  dim: { dir: [0.75, 0.25, 0.4], light: [0.9, 0.62, 0.52], ceil: [0.98, 0.98, 1.02], gain: 0.66, sun: 0, tint: [0.32, 0.34, 0.52], room: [0.42, 0.43, 0.52], amb: [0.4, 0.42, 0.64], lamp: 1, zen: '#26305a', hor: '#9a6a6a', low: '#3a3550' },
} satisfies Record<string, Palette>;
export type PaletteName = keyof typeof PALETTES;

/** Vòm trời: cầu lật trong, luôn nằm ở mặt phẳng xa, không đổ bóng, `collide` không đo. */
export function skyDome(radius = 120): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 32, 16),
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uLow: { value: new THREE.Color() } },
    }),
  );
  sky.userData.noShadow = true;
  sky.userData.noCollide = true;
  return sky;
}

/** Đèn trần: nguồn chính trong nhà, coi như một mảng đèn rộng trên trần. */
export interface CeilingLight {
  /** y mặt trần (rig, âm là lên cao): vật cao hơn không che đèn trần. */
  y: number;
  /** Hướng từ vật về phía đèn (rig); mặc định thẳng đứng nên bóng ngắn, rơi ngay dưới người và đồ. Nghiêng thì tường quay lưng với đèn tự che phần dưới. */
  dir?: Vec3;
  /** 0 chỉ mặt ngửa về đèn mới sáng; lớn dần thì tường đứng sáng như dưới đèn tấm rộng. Mặc định 1. */
  wrap?: number;
  /** Ánh dội cho mặt quay khỏi đèn (trần, gầm), 0–1: 0,3 là dải giữa. Mặc định 0,3. */
  fill?: number;
  /** Tấm đèn rải khắp trần: mặt đứng dưới vật nhô khỏi tường (tủ treo) nhận ánh xiên từ giữa phòng; bóng dưới vật dài cỡ bề nhô
   *  chia `spread` rồi sáng lại. 0 là đèn rọi thẳng: cả dải tường dưới vật tối. Mặc định 0,6. */
  spread?: number;
  /** Độ sáng cả phòng (đèn trần và ánh dội), 0–1: hạ xuống khi đèn rọi sân khấu bật. Mặc định 1. */
  intensity?: number;
  /** Độ loe bóng theo khoảng cách vật che → mặt nhận (cỡ mảng đèn / độ cao trần): vật mảnh như người cách sàn xa thì
   *  bóng nhạt, vật rộng như mặt bàn vẫn đậm ở giữa. Mặc định 0,08. */
  soft?: number;
  /** Độ đậm bóng đổ chỗ bị che hết, 0–1: ánh dội trong phòng làm bóng không đen hẳn. Mặc định 0,4. */
  shadow?: number;
}

/** Cửa sổ trên tường đứng: nắng xiên lọt qua ô kính thành một mảng sáng có bóng sắc. */
export interface WindowLight {
  /** Tâm ô cửa (rig) */
  at: Vec3;
  /** Pháp tuyến tường hướng vào phòng (rig) */
  normal: Vec3;
  width: number;
  height: number;
  /** Mặt trời lệch khỏi pháp tuyến cửa quanh trục đứng, độ. Mặc định 30. */
  azimuth?: number;
  /** Số cột, số hàng ô kính */
  bars?: [cols: number, rows: number];
  /** Bề song cửa (px). Mặc định 6. */
  frame?: number;
  /** Bề dày tường (px): vật trong lớp này và ngoài phòng không che nắng. Mặc định 20. */
  depth?: number;
  /** Nắng qua cửa có bản đồ bóng riêng. Mặc định có. */
  shadow?: boolean;
}

/** Đèn cục bộ: đèn rọi khi có `angle`, đèn điểm khi không. */
export interface Lamp {
  /** Chỗ bóng đèn (rig) */
  at: Vec3;
  /** Điểm đèn rọi vào (rig); mặc định thẳng xuống. */
  target?: Vec3;
  /** Nửa góc chùm, độ; từ 80 trở lên là đèn điểm, không bóng. Mặc định 180. */
  angle?: number;
  /** Phần mép chùm nhoè, 0–1. Mặc định 0,2. */
  penumbra?: number;
  color?: THREE.ColorRepresentation;
  /** 0 là tắt */
  intensity?: number;
  /** Tầm sáng (px): mờ dần từ 70% tầm, tắt hẳn ở `range`. Mặc định 900. */
  range?: number;
  /** Có bản đồ bóng (đèn rọi, chỉ `MAX_LAMP_SHADOWS` đèn đầu được). Mặc định có. */
  shadow?: boolean;
  /** Đèn thắp người ra sao (`LampPeople`). Mặc định `people` của bộ đèn. */
  people?: LampPeople;
}

/**
 * Đèn cục bộ thắp người (vật liệu `PERSON`: vải, tóc, da, đồ đội đeo) ra sao: `none` không thắp, người chỉ nhận đèn chính
 * và bảng màu; `flat` ấm lên đều theo nón và tầm (da `LAMP_FLAT`, vải và tóc `LAMP_EVEN`), không theo hướng mặt, không bậc; `bands` hai bậc
 * theo hướng mặt như đồ đạc (đèn rọi sân khấu quét người).
 */
export type LampPeople = 'none' | 'flat' | 'bands';
const LAMP_PEOPLE: Record<LampPeople, number> = { none: 0, flat: 1, bands: 2 };

/** Bộ đèn một phòng khai một lần; đổi theo `t` thì gọi lại `setLights` mỗi khung. */
export interface LightRig {
  /** Không có thì đèn chính là mặt trời của bảng màu (ngoài trời). */
  ceiling?: CeilingLight;
  window?: WindowLight;
  lamps?: Lamp[];
  /** Hộp phòng (rig): hộp bóng tự tính không vượt ra ngoài. Không có thì lấy hộp mọi vật đổ bóng trong cảnh. */
  bounds?: { min: Vec3; max: Vec3 };
  /** Bóng tiếp xúc ở hậu kỳ: `radius` px, `strength` 0 là tắt. Mặc định 35 và 1. */
  ao?: { radius?: number; strength?: number };
  /** Đèn cục bộ thắp người ra sao khi đèn không tự khai `people`. Mặc định `flat`. */
  people?: LampPeople;
}

/** Trạng thái đèn đã đổi sang three, cho pipeline dựng bản đồ bóng. */
export const LIGHTING = {
  keyClip: null as THREE.Plane | null,
  window: null as null | { corners: THREE.Vector3[]; clip: THREE.Plane; shadow: boolean },
  lamps: [] as { pos: THREE.Vector3; target: THREE.Vector3; angle: number; far: number; slot: number; on: boolean }[],
  bounds: null as THREE.Box3 | null,
  ao: { radius: 0.35, strength: 1 },
};

// như toThree của khoi.ts
const T = ([x, y, z]: Vec3) => new THREE.Vector3(x * 0.01, -y * 0.01, -z * 0.01);
const UP = new THREE.Vector3(0, 1, 0);
const deg = Math.PI / 180;
let palette: PaletteName = 'day';
let rig: LightRig = {};

function applyLights() {
  const p: Palette = PALETTES[palette];
  const c = rig.ceiling;
  const sunDir = new THREE.Vector3(...p.dir).normalize();
  if (c) {
    G.uLightDir.value.copy(T(c.dir ?? [0, -100, 0]).normalize());
    G.uLightColor.value.setRGB(...p.ceil);
    G.uKeyWrap.value = c.wrap ?? 1;
    G.uKeyFill.value = c.fill ?? 0.3;
    G.uKeySpread.value = c.spread ?? 0.6;
    G.uRoomGain.value = p.gain * (c.intensity ?? 1);
    G.uShadowInfo.value.z = c.soft ?? 0.08;
    G.uShadowInfo.value.w = 48;
    G.uKeyShade.value = c.shadow ?? 0.4;
    LIGHTING.keyClip = new THREE.Plane(new THREE.Vector3(0, -1, 0), -c.y * 0.01 - 0.03);
  } else {
    G.uLightDir.value.copy(sunDir);
    G.uLightColor.value.setRGB(...p.light);
    G.uKeyWrap.value = 0;
    G.uKeyFill.value = 0;
    G.uKeySpread.value = 0;
    G.uRoomGain.value = 1;
    G.uShadowInfo.value.z = 0.015;
    G.uShadowInfo.value.w = 3;
    G.uKeyShade.value = 1;
    LIGHTING.keyClip = null;
  }
  const lc = G.uLightColor.value;
  G.uKey.value = Math.max(lc.r, lc.g, lc.b) > 0.01 ? 1 : 0;
  G.uShadowTint.value.setRGB(...(c ? p.room : p.tint));
  G.uAmbient.value.setRGB(...p.amb);

  const w = rig.window;
  if (w && p.sun > 0) {
    const n = T(w.normal).setY(0).normalize(), u = new THREE.Vector3().crossVectors(UP, n).normalize();
    const ctr = T(w.at), hw = (w.width * 0.01) / 2, hh = (w.height * 0.01) / 2;
    const [cols, rows] = w.bars ?? [1, 1], fr = (w.frame ?? 6) / 2;
    G.uWinC.value.copy(ctr);
    G.uWinU.value.copy(u).divideScalar(hw);
    G.uWinV.value.copy(UP).divideScalar(hh);
    G.uWinN.value.copy(n);
    G.uWinBars.value.set(cols, rows, (fr * cols) / w.width, (fr * rows) / w.height);
    const el = Math.asin(sunDir.y), az = (w.azimuth ?? 30) * deg;
    const out = n.clone().negate().applyAxisAngle(UP, az);
    G.uSunDir.value.copy(out.multiplyScalar(Math.cos(el)).addScaledVector(UP, Math.sin(el))).normalize();
    G.uSun.value = p.sun;
    G.uSunColor.value.setRGB(...p.light).multiplyScalar(1.45);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ctr.clone().addScaledVector(u, a * hw).addScaledVector(UP, b * hh));
    LIGHTING.window = { corners, clip: new THREE.Plane(n.clone(), -n.dot(ctr) - (w.depth ?? 20) * 0.01), shadow: w.shadow ?? true };
  } else {
    G.uSun.value = 0;
    LIGHTING.window = null;
  }

  const lamps = (rig.lamps ?? []).slice(0, MAX_LAMPS);
  let slot = 0;
  LIGHTING.lamps = lamps.map((l, i) => {
    const pos = T(l.at), target = T(l.target ?? [l.at[0], l.at[1] + 100, l.at[2]]);
    const a = Math.min(l.angle ?? 180, 180), point = a >= 80, pen = l.penumbra ?? 0.2;
    const on = (l.intensity ?? 1) > 0;
    const shadow = on && !point && (l.shadow ?? true) && slot < MAX_LAMP_SHADOWS;
    const far = (l.range ?? 900) * 0.01;
    G.uLampPos.value[i].copy(pos);
    G.uLampDir.value[i].copy(target).sub(pos).normalize();
    G.uLampColor.value[i].set(l.color ?? '#ffd59a').multiplyScalar(l.intensity ?? 1);
    G.uLampCone.value[i].set(point ? -2 : Math.cos(a * deg), point ? -1 : Math.cos(a * deg * (1 - pen)), far, shadow ? slot : -1);
    G.uLampPeople.value[i] = LAMP_PEOPLE[l.people ?? rig.people ?? 'flat'];
    return { pos, target, angle: a * deg, far, slot: shadow ? slot++ : -1, on };
  });
  G.uLampCount.value = lamps.length;

  LIGHTING.bounds = rig.bounds ? new THREE.Box3().setFromPoints([T(rig.bounds.min), T(rig.bounds.max)]) : null;
  LIGHTING.ao = { radius: (rig.ao?.radius ?? 35) * 0.01, strength: rig.ao?.strength ?? 1 };
}

/**
 * Khai bộ đèn (rig): đèn trần, nắng qua cửa sổ, đèn cục bộ, hộp phòng, bóng tiếp xúc. Ghép với giờ trong ngày của
 * `setPalette` vào uniform chung `G`. Rẻ, gọi lại mỗi khung được khi đèn chạy theo `t`. `setLights()` về ngoài trời.
 */
export function setLights(r: LightRig = {}) {
  rig = r;
  applyLights();
}

/** Đổi giờ trong ngày: uniform chung `G`, màu trời của `sky`, và vật `userData.lamp` trong `scene` sáng khi có đèn. */
export function setPalette(name: PaletteName, { scene, sky }: { scene?: THREE.Object3D; sky?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> } = {}) {
  palette = name;
  applyLights();
  const p = PALETTES[name];
  if (sky) {
    sky.material.uniforms.uZenith.value.set(p.zen);
    sky.material.uniforms.uHorizon.value.set(p.hor);
    sky.material.uniforms.uLow.value.set(p.low);
  }
  scene?.traverse((o) => {
    const u = (o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
    if (o.userData.lamp && u && u.uEmissive) u.uEmissive.value = p.lamp ? 0.9 : 0;
  });
}

applyLights();
