// mix.js — hoạt cảnh đang ở mùa / thời tiết / địa hình nào thì nghe thấy gì.
// Mỗi lớp là một file lặp liền mạch trong assets/sounds/ (nguồn + giấy phép: README.txt ở đó).

/**
 * Trọng số 0–1 do engine hoạt cảnh tính theo vị trí trên hành trình (chuyển chặng thì tăng/giảm dần).
 * @typedef {{
 *   rainW:number, stormW:number, snowW:number, springW:number, summerW:number, autumnW:number,
 *   birdsW:number, oceanW:number, riverW:number,
 *   engine:?EngineSound, throttle:number
 * }} SceneEnv
 * engine: tiếng động cơ của hoạt cảnh (null = không có); throttle: tốc độ hiện tại / tốc độ gốc.
 */

/** @typedef {{file:string, pitch:number}} EngineSound — pitch: tốc độ phát ở tốc độ gốc */

/** Động cơ hơi nhỏ đi khi bão / bão tuyết át tiếng, to lên khi tăng tốc */
export function engineLevel(e) {
  return (1 - e.stormW * 0.25 - e.snowW * 0.15) * Math.min(1.25, Math.sqrt(e.throttle || 1));
}

/** Tốc độ phát (= cao độ) theo ga: tăng tốc 1.5× → cao hơn ~1.3× */
export function engineRate(e) {
  return e.engine.pitch * Math.pow(e.throttle || 1, 0.6);
}

/** Trời yên: 1 khi không mưa, không tuyết */
const calm = (e) => Math.max(0, 1 - e.rainW - e.snowW);

/** file (không đuôi) → độ to 0–1 theo SceneEnv */
export const LAYERS = {
  rain: (e) => e.rainW * 0.6 + e.stormW * 0.4, // rainW đã gồm cả chặng bão
  'storm-wind': (e) => e.stormW * 0.9 + (e.rainW - e.stormW) * 0.2,
  blizzard: (e) => e.snowW,
  breeze: (e) => calm(e) * (e.autumnW * 0.7 + e.springW * 0.25 + e.summerW * 0.25),
  birds: (e) => calm(e) * e.birdsW * (1 - e.oceanW) * (e.springW * 0.6 + e.summerW * 0.4 + e.autumnW * 0.3),
  cicadas: (e) => calm(e) * e.summerW * (1 - e.oceanW * 0.8) * 0.35,
  waves: (e) => e.oceanW * (0.8 - e.stormW * 0.3 - e.snowW * 0.4),
  river: (e) => e.riverW * (0.5 - e.rainW * 0.25),
};

export const THUNDERS = ['thunder-1', 'thunder-2', 'thunder-3', 'thunder-4'];
