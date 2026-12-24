// 寸法・速さ・色は、全部このファイルにまとめる。
// 単位はメートルと秒。
// 座標：x = 左の壁が0、右の壁が2.3 ／ z = 車内のいちばん前が0、後ろほど大きい ／ y = 床からの高さ

export const BUS = {
  outerLength: 10.5, // 国の資料の大型バス
  outerWidth: 2.5, // 国の資料の大型バス
  width: 2.3, // 仮の値
  height: 2.3, // 仮の値
  zEnd: 10.1, // 車内のいちばん後ろ
  floorAboveGround: 0.27, // 国の標準仕様（これ以下）
} as const;

export const DRIVER = { zEnd: 1.9, xStart: 1.2 } as const; // 仮の値

export const AISLE = { xStart: 0, xEnd: 0.8, zStart: 1.9, zEnd: 10.1 } as const;

export const STANDING = { xStart: 0.8, xEnd: 2.3, zStart: 4.9, zEnd: 7.1 } as const;

// 車いすの場所。立つ場所の右の壁ぞい。
export const WHEELCHAIR = { length: 1.3, width: 0.75 } as const;

export const DOORS = {
  height: 1.95, // 仮の値
  board: { zStart: 4.95, zEnd: 5.95 }, // 乗り口
  exit: { zStart: 6.05, zEnd: 7.05 }, // 降り口
} as const;

// 回る座席（長丸）
export const RING = {
  length: 3.0,
  width: 1.5,
  seats: 8,
  clearance: 0.02, // 壁や仕切りとのすき間
  railRadius: 0.25, // 座席の間かくを測るレールの半径
  frontZ: 1.9, // 前の輪が始まる z
  rearZ: 7.1, // 後ろの輪が始まる z
  centerX: 1.55,
} as const;

export const SEAT = {
  width: 0.45,
  height: 0.42,
  backTop: 0.98,
  // 扇形の座席。r は輪の中心線からの距離、half は幅の半分。
  innerR: 0.05,
  innerHalf: 0.08,
  fullWidthR: 0.22,
  backR: 0.11, // ここまでが背もたれ
  frontR: 0.5, // 座る面の前のはし
} as const;

export const PARTITION = { thickness: 0.03, height: 0.95 } as const; // 立つ場所の前後の仕切り

export const PLAYER = {
  radius: 0.2, // 体の半径
  eyeStand: 1.55,
  walkSpeed: 1.1,
  start: { x: 0.4, z: 9.7, yaw: 0 }, // 通路のいちばん後ろ。前（運転席のほう）を向く
  mouseSpeed: 0.0024, // ラジアン／ピクセル
  keyTurnSpeed: 1.6, // ラジアン／秒
  mouseJumpLimit: 150, // 1回でこれより大きい動きは、まちがいとして無視（ピクセル）
  maxPitch: 1.3,
} as const;

// バスの外で歩ける広さ
export const OUTSIDE = { xMin: -1.9, zMin: 2, zMax: 10 } as const;

export const COLORS = {
  sky: 0xd9dcdf,
  floor: 0xb4b7ba,
  aisle: 0x8b8f93,
  standing: 0xc3c6c9,
  wheelchair: 0xa9adb1,
  wall: 0xe6e7e8,
  ceiling: 0xf0f0f0,
  partition: 0xa5a9ad,
  pole: 0x6d7277,
  seat: 0x9a9ea3,
  seatBack: 0x83888d,
  footPlate: 0x777c81,
  driver: 0xa0a4a8,
  sidewalk: 0xc7c9cb,
  road: 0x8f9396,
  edge: 0x4b5056,
  measure: 0x111417,
} as const;

export const FOV = { landscape: 68, portrait: 82 } as const;
