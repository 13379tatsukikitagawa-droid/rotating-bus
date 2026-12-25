// ふつうのバスで、まわりの人と自分が言うことば。ことばごとに、体の動きも決まっている。

/** startle = びっくりする、stagger = よろける、sigh = ため息をついて首をふる、shout = 身を乗り出してどなる */
export type ReactKind = 'startle' | 'stagger' | 'sigh' | 'shout';
type Word = [text: string, react: ReactKind];

/** いらいらの強さごとの、まわりの人のことば */
export const words: Word[][] = [
  [['おっと', 'startle'], ['わっ', 'startle'], ['えっ、降りるの？', 'startle'], ['せまいなあ…', 'sigh']],
  [['いたっ！', 'stagger'], ['おさないで！', 'stagger'], ['はぁ…', 'sigh'], ['うわっ、とと', 'stagger']],
  [['まだ通るの？', 'sigh'], ['チッ', 'sigh'], ['足、ふんだよ！', 'shout'], ['ちょっと！', 'shout']],
  [['はやくして！！', 'shout'], ['いいかげんにして！！', 'shout'], ['もう！！', 'shout'], ['何回言うの！？', 'shout']],
];
/** 自分のことば。だんだん必死になる */
export const sorryWords = ['すみません', 'すみません！', '降ります、すみません', 'すみません、すみません！', '通してください！', 'ほんとうに、すみません！'];
/** 最後に、追いつめる人たちのことば */
export const mobWords = ['おそいんだよ！！', '足、何回ふんだ！！', '「すみません」言いすぎ！！', 'もう、がまんできない！！', 'せまいんだよ！！'];
export const afterWords = ['ふう、すっきり', 'あ、やりすぎた…'];
