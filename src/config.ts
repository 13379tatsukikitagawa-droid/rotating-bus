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

// 回る座席。長丸のレールの上を、席が動く。
export const RING = {
  length: 3.0,
  width: 1.5,
  clearance: 0.02, // 壁や仕切りとのすき間
  frontZ: 1.9, // 前の輪が始まる z
  rearZ: 7.1, // 後ろの輪が始まる z
  centerX: 1.55,
  speed: 0.2, // 回る速さ（メートル／秒、すわった人の腰の位置で測る）
  ramp: 1.5, // 動き始めと止まるときの、なめらかにする時間（秒）
  waitBeforeTurn: 2.5, // すわってから回り始めるまで（秒）
  holdAfterBag: 8, // 自分が荷物を置いてから、すわるまで回さずに待つ時間（秒）
} as const;

// 輪ごとのちがい。r は、輪の中心線からの距離。
// rail = すわった人の腰の位置、wellR = 荷物おき場の内側、backR = 背もたれの前の面
export const RINGS = [
  { kind: 'bench', zStart: RING.frontZ, seats: 10, rail: 0.3, wellR: 0.13, backR: 0.185 }, // 前：2人がけの席が5つ
  { kind: 'sofa', zStart: RING.rearZ, seats: 10, rail: 0.32, wellR: 0.16, backR: 0.205 }, // 後ろ：つながった長丸のソファー
] as const;

// ソファーの形
export const SOFA = {
  height: 0.43, // すわる面の高さ
  backTop: 0.86, // 背もたれの上
  frontR: 0.6, // すわる面の前のはし
  footR: 0.46, // 足を引ける場所の奥
} as const;

// 2人がけの席の形
export const BENCH = {
  count: 5,
  half: 0.44, // 幅の半分
  personOffset: 0.22, // 席のまん中から、1人の体のまん中まで
  toeIn: 0.09, // ひざを少し内側へ向ける角度（曲がるところで壁に当たらないように）
  innerR: 0.14,
  frontR: 0.57,
  backTop: 0.88,
} as const;

// 真ん中の荷物おき場。座席は回るが、荷物は動かない。
export const LUGGAGE = {
  slots: 10, // 1つの輪で、1人に1つ
  pitch: 0.165, // 1つの場所の幅
  floorY: 0.44, // 荷物をおく台の高さ
  bag: { width: 0.27, height: 0.42, depth: 0.135 }, // 通勤・通学のリュックくらい（仮の値）
  emptySlots: [5, 15], // 空けておく場所（前の輪が0〜9、後ろの輪が10〜19）
} as const;

export const PARTITION = { thickness: 0.03, height: 0.95 } as const; // 立つ場所の前後の仕切り

export const PLAYER = {
  radius: 0.2, // 体の半径
  eyeStand: 1.55,
  eyeSit: 1.15,
  bagTime: 1.8, // 荷物を置く・取る時間（秒）
  turnTime: 1.4, // すわる前に、席に背を向ける時間（秒）
  sitTime: 1.0, // 腰をおろす時間（秒）
  reach: 0.6, // 席に手がとどく距離
  walkSpeed: 1.1,
  clearOfDoor: -1.45, // 降りたあと、ここまではなれれば、ほかの人のじゃまにならない x
  start: { x: 0.4, z: 9.7, yaw: 0 }, // 通路のいちばん後ろ。前（運転席のほう）を向く
  mouseSpeed: 0.0024, // ラジアン／ピクセル
  keyTurnSpeed: 1.6, // ラジアン／秒
  touchSpeed: 0.0052, // 指でなぞるときの、見回す速さ（ラジアン／ピクセル）
  touchFast: 1.9, // すばやくなぞると、最大でこの倍まで大きく動く
  touchPitch: 0.6, // 上下は、左右よりゆっくり
  touchSmooth: 24, // 指の動きを、なめらかにつなぐ強さ（大きいほど、すぐ動く）
  stickTurn: 1.9, // スティックを左右にたおしたときの、向きを変える速さ（ラジアン／秒）
  stickDead: 0.34, // 左右のずれが、これより小さければ、まっすぐ進む
  guideTurn: 1.5, // 前に進んでいるとき、道に合わせて向きを変える速さ（ラジアン／秒）
  faceTurn: 3.4, // 「〜のほうを向く」を押したときの速さ（ラジアン／秒）
  level: -0.08, // 歩いていると、見る高さがここへもどる
  mouseJumpLimit: 150, // 1回でこれより大きい動きは、まちがいとして無視（ピクセル）
  maxPitch: 1.3,
} as const;

// バスの外で歩ける広さ
export const OUTSIDE = { xMin: -1.9, zMin: 2, zMax: 10 } as const;

// 運賃を払う場所。運賃箱は運転席の横、ICカードの機械はドアの近く。
// どちらも、通路の0.8より内側（右側）に置いて、通路をせまくしない。
export const FARE = {
  box: { x0: 0.88, x1: 1.17, z0: 0.72, z1: 1.2, height: 1.02 }, // 運賃箱（仮の値）
  boardReader: { x0: 0.82, x1: 0.97, z0: 4.935, z1: 5.07 }, // 乗るとき：ICと整理券
  exitReader: { x0: 0.82, x1: 0.97, z0: 6.93, z1: 7.065 }, // 降りるとき：IC
  price: 210, // 円。架空の運賃
  padY: 1.07, // カードをかざす所の高さ
} as const;

// 降りるときの、ICカードのタッチ。2つのバスで同じ
export const TAP = {
  zone: { z0: 5.9, z1: 7.3 }, // 回転バスで、機械が見えて、手がとどく通路の範囲
  reach: 1.2, // 機械からこの長さの中なら、タッチできる
  reachTime: 0.4, // 手をのばす時間（秒）
  holdTime: 0.55, // 「ピッ」と鳴ってから、手をもどすまで（秒）
  backTime: 0.3,
} as const;

// 架空のバス停。順番に回る
export const STOPS = ['もみじ通り', 'さくら公園前', 'ひだまり病院前', 'みどり橋'] as const;

// バスの走り方とドア（どれも仮の値）
export const DRIVE = {
  speed: 8.3, // 町の中での速さ（メートル／秒）。時速30km
  ramp: 10, // 発車してからこの速さになるまで、止まり始めてから止まるまで（秒）
  firstLeg: 55, // 始まりの停留所から、次の停留所まで（秒）
  nextLeg: 70, // その先の、停留所から停留所まで（秒）
  doorTime: 2, // ドアが開く・閉まる時間（秒）
  waitToClose: 1.2, // 乗り降りが終わってから、ドアを閉め始めるまで（秒）
  waitToGo: 1, // ドアが閉まってから、発車するまで（秒）
  waitToOpen: 0.7, // 止まってから、ドアが開き始めるまで（秒）
  prepare: 30, // 着くこの秒数前から、降りる人の席を通路側へ回す（1周に約25秒かかる）
  offerUntil: 38, // 着くこの秒数前になったら、もう席をゆずり始めない
  hideAfter: 100, // 降りたあと、バスがこの長さだけ遠くへ行ったら、計算を止める（メートル）
} as const;

// 音と放送。大きさは 0〜1（どれも仮の値）
export const SOUND = {
  volume: 0.8, // 全体
  idle: 0.05, // 停車中のエンジン
  engine: 0.1, // 走っているときのエンジン
  enginePitch: 46, // エンジンの低さ（ヘルツ）
  road: 0.24, // タイヤの音
  turn: 0.115, // 座席が回る音。静かに
  fullTurn: 0.2, // この速さ（メートル／秒）で回ると、回る音がいちばん大きい
  otherEar: 0.45, // 横からの音が、反対の耳にとどく割合
  door: 0.26,
  press: 0.22, // 降車ボタン
  bonk: 0.3, // まんがの「ポカッ」
  sorry: 0.1, // 「すみません」
  tap: 0.2, // ICカードの「ピッ」
  tut: 0.3, // 「チッ」
  chime: 0.14, // 放送の前の音
  voice: 1,
  voiceSpeed: 1, // 声の速さ
  duck: 0.5, // 放送の声が出ている間、走る音をこの割合に下げる
  nextAfter: 5, // 発車してから「次は」を言うまで（秒）
  soonBefore: 14, // 着くこの秒数前に「まもなく」を言う
  chimeTime: 0.9, // 放送の前の音の長さ（秒）
  captionBase: 1.2, // 字幕を出す時間 = これ + 1文字ごとの時間（秒）
  captionPerLetter: 0.16,
  captionMax: 8, // 声が終わらなくても、この秒数で消す
  dropAfter: 6, // この秒数より待った放送は、もう言わない
} as const;

export const CROWD = {
  total: 38, // 自分を入れた人数（運転手は入れない）。席が2つ空いていて、全部うまると40人
  emptySeats: [3, 11], // 空いている席（前の輪が0〜9、後ろの輪が10〜19）
  seed: 20261,
  bodyRadius: 0.12, // 体の厚みの半分
  shoulderHalf: 0.095, // 肩の丸の中心までの長さ（肩はば = 2 ×(これ + 厚みの半分)）
  gap: 0.012, // 人と人のすき間
} as const;

// ふつうのバス（第1幕）。車体とドアの場所、乗れる人数は、回転バスと同じにする。
export const PLAIN = {
  single: 0.42, // 1人がけの席の幅
  double: 0.85, // 2人がけの席の幅。真ん中の通路は 2.3 − 0.85×2 = 0.6
  pitch: 0.76, // 前の席との間かく
  lastHip: 9.83, // いちばん後ろの席で、腰がある所の z
  rearZ: 7.1, // 後ろの席が始まる z
  frontHip: { left: 3.1, right: 2.34 }, // 前の、1人がけの席の1つ目
  boardReader: { x0: 0.3, x1: 0.45, z0: 4.83, z1: 4.93 }, // ICカードの機械
  exitReader: { x0: 0.6, x1: 0.75, z0: 6.98, z1: 7.08 },
  standing: 16, // 立っている人。席が24なので、全部で40人
  startLeft: 26, // 着くこの秒数前から始まる
  nextLeft: 23, // 着くこの秒数前に「次は」を言う
  bodyRadius: 0.145, // 体を横にして通るときの、自分の半径
  slow: 0.38, // 人の間を通るときの速さ（ふつうに歩く速さの何倍か）
  reach: 0.92, // 「すみません」がとどく距離。前へ進むと、自動で言う
  sorryTime: 0.8, // 次の「すみません」まで（秒）
  asideSpeed: 0.75, // よける人の速さ
  asideTime: 0.3, // 声をかけられてから、動き始めるまで（秒）
  asideAgain: 1.3, // よけたのに、まだじゃまなとき、もう一度言うまで（秒）
  asideStep: 0.5, // 広い所で、よける長さ
  phones: [2, 9, 13], // スマホに夢中で、1回目は気づかない人の番号
  angerPerSorry: 0.09, // 「すみません」1回で、まわりがいらいらする量（1でいっぱい）
  angerPerSecond: 0.012,
  bubbleEvery: 1.1, // ふき出しが出る間かく（秒）
  bubbles: 3, // 1度に出る、ふき出しの数
  bubbleTime: 1.9,
  reactTime: 1.5, // びっくりする、よろける、どなる、などの長さ（秒）
  tapSpot: { x: 0.26, z: 6.66 }, // タッチするときに立つ所。機械の面が見える
  tapZone: { x: 0.72, z0: 5.95, z1: 6.96 }, // 降り口の前。ここでICカードをタッチする
} as const;

// 最後の「ボコボコ」。まんがのような作り話なので、結果の時間には入れない
export const MOB = {
  people: 5,
  corner: { x: 0.24, z: 6.55 }, // ドアを背にして、追いつめられる所
  near: 0.66, // 前の3人との距離
  far: 1.1, // 後ろの2人との距離
  calm: 1.2, // 「やっと降りられる」と思っている時間（秒）
  windUp: 1.5, // こぶしをふり上げている時間（秒）
  blows: 9, // たたかれる回数
  gap: 0.36, // 次にたたかれるまで（秒）。まぶしくならないよう、1秒に3回より少なく
  fly: 0.75, // ドアの外へ、ふき飛ぶ時間（秒）
  landX: -1.35, // 落ちる所
  floor: 1.9, // すわりこんでいる時間（秒）
  up: 1, // 立ち上がる時間（秒）
  eyeFloor: 0.62,
  jolt: 0.075, // たたかれたときの、画面のゆれ（ラジアン）
} as const;

// 乗客の動き（段階3）
export const PEOPLE = {
  startWait: 4, // 始まってから、外の人が乗り始めるまで（秒）
  walkSpeed: 0.8, // 混んだ車内なので、ゆっくり
  yieldSpeed: 0.45, // よける速さ
  yieldReach: 0.8, // 近づいてくる人に気づく距離
  returnSpeed: 0.3, // 元の場所へ戻る速さ
  turnSpeed: 4, // 向きを変える速さ（ラジアン／秒）
  riseTime: 1.2,
  bagTime: 1.3,
  tapTime: 0.6, // ICカードをタッチする時間
  frontX: 0.6, // 席の前に立つ x
  aisleX: 0.45, // 通路で歩く線
  bagReach: 0.7, // 荷物に手がとどく、前後の距離
  offSeats: [2, 7, 12, 15, 16], // 降りる、すわっている人（前の輪が0〜9、後ろの輪が10〜19）
  offStanding: 3, // 降りる、立っている人の数
  wantSeat: 6, // 次にすわりたい、立っている人の数（ほかの人は、すぐ降りるので立つ）
  priority: 2, // そのうち、先にゆずる人の数
  boarding: 5, // 1つの停留所で乗ってくる人の数
  nudgeSpeed: 0.45, // 自分が道をふさいだとき、そっと横へ寄る速さ
} as const;

export const COLORS = {
  // 差し色は、回る座席の青だけ
  seat: 0x1d5fc4,
  floor: 0xa9a59d,
  aisle: 0x55565a,
  standing: 0xbab5aa,
  wheelchair: 0x9b978e,
  line: 0xe9e6dc,
  wall: 0xf1eee7,
  wallLow: 0xcfccc5,
  ceiling: 0xf7f4ee,
  partition: 0xdad7d0,
  plastic: 0x3a3d42,
  shell: 0x8f9399,
  footPlate: 0x4b4e53,
  steel: 0xd2d4d6,
  rubber: 0x17181a,
  fareBox: 0xc8cbcd,
  glass: 0x9db2c4,
  sidewalk: 0x4f4f53,
  road: 0x232429,
  measure: 0x111417,
} as const;

// 明かりの強さ
export const LIGHT = { exposure: 1.0, around: 1.5, ceiling: 1.9, reflect: 0.6 } as const;

export const FOV = { landscape: 68, portrait: 88 } as const;
