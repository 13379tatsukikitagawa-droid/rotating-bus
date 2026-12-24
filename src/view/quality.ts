// 指で使う機械（スマホ・タブレット）では、細かい形をへらして軽くする。文字や動きは変えない。
export const lite = matchMedia('(pointer: coarse)').matches;

/** 形の分け方の数。スマホでは k 倍にへらす */
export const cut = (n: number, k: number, min: number) => (lite ? Math.max(min, Math.round(n * k)) : n);

export const quality = lite
  ? { pixelRatio: 1.5, minPixelRatio: 1, shadowMap: 1024, shadowEvery: 4 }
  : { pixelRatio: 2, minPixelRatio: 1, shadowMap: 2048, shadowEvery: 3 };
