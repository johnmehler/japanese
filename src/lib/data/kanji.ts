export interface KanjiCompound {
	word: string;
	reading: string;
	meaning: string;
}

export interface KanjiItem {
	id: string;
	char: string;
	meaning: string;
	onyomi: string[];
	kunyomi: string[];
	radical: string;
	radicalMeaning: string;
	strokes: number;
	jlpt: 'N5' | 'N4';
	group: 'numbers-time' | 'nature-elements' | 'people-body' | 'actions' | 'adjectives' | 'places-life';
	mnemonic: string;
	compounds: KanjiCompound[];
}

export const KANJI_GROUPS: { id: KanjiItem['group']; label: string; jp: string }[] = [
	{ id: 'numbers-time', label: 'Numbers & Time', jp: '数・時' },
	{ id: 'nature-elements', label: 'Nature & Elements', jp: '自然' },
	{ id: 'people-body', label: 'People & Body', jp: '人・体' },
	{ id: 'actions', label: 'Core Actions', jp: '動作' },
	{ id: 'adjectives', label: 'Qualities & Size', jp: '形容' },
	{ id: 'places-life', label: 'Places & Daily Life', jp: '場所・生活' }
];

const G = {
	t: 'numbers-time',
	n: 'nature-elements',
	p: 'people-body',
	a: 'actions',
	q: 'adjectives',
	l: 'places-life'
} as const;

type GKey = keyof typeof G;
type Row = [string, string, string, string, string, string, string, number, GKey, string, string, 'N4'?];

const split = (s: string) => (s ? s.split(',') : []);
const mkCompounds = (s: string): KanjiCompound[] =>
	s.split(';').map((c) => {
		const [word, reading, meaning] = c.split('|');
		return { word, reading, meaning };
	});

const ROWS: Row[] = [
	// Numbers & Time
	['ichi', '一', 'one', 'イチ,イツ', 'ひと(つ)', '一', 'one', 1, 't', 'A single horizontal finger held sideways.', '一人|ひとり|one person;一日|ついたち / いちにち|1st of month / one day'],
	['ni', '二', 'two', 'ニ', 'ふた(つ)', '二', 'two', 2, 't', 'Two horizontal strokes: heaven above, earth below.', '二人|ふたり|two people;二月|にがつ|February'],
	['san', '三', 'three', 'サン', 'みっ(つ)', '一', 'one', 3, 't', 'Three stacked bars: sky, humanity, and earth.', '三日|みっか|3rd of month / 3 days;三百|さんびゃく|three hundred'],
	['shi', '四', 'four', 'シ', 'よん,よっ(つ)', '囗', 'enclosure', 5, 't', 'A window box with two curtains dividing it into four panes.', '四時|よじ|4 o’clock;四月|しがつ|April'],
	['go', '五', 'five', 'ゴ', 'いつ(つ)', '二', 'two', 4, 't', 'A stylized Roman numeral V trapped between top and bottom bars.', '五分|ごふん|five minutes;五月|ごがつ|May'],
	['juu', '十', 'ten', 'ジュウ', 'とお', '十', 'ten', 2, 't', 'Two crossed hands — ten fingers total.', '十分|じゅっぷん / じゅうぶん|10 minutes / enough;十日|とおか|10th of month / 10 days'],
	['hyaku', '百', 'hundred', 'ヒャク', '', '白', 'white', 6, 't', 'One (一) over white (白) — one full sack of white rice.', '百円|ひゃくえん|100 yen;六百|ろっぴゃく|600'],
	['nichi', '日', 'day, sun', 'ニチ,ジツ', 'ひ,か', '日', 'sun', 4, 't', 'The sun squared off with a sunspot line across the center.', '日本|にほん|Japan (sun’s origin);毎日|まいにち|every day'],
	['getsu', '月', 'month, moon', 'ゲツ,ガツ', 'つき', '月', 'moon', 4, 't', 'A crescent moon with clouds drifting across.', '月曜日|げつようび|Monday;今月|こんげつ|this month'],
	['nen', '年', 'year', 'ネン', 'とし', '干', 'dry / shield', 6, 't', 'A farmer carrying a yearly grain harvest.', '今年|ことし|this year;去年|きょねん|last year'],
	['ji', '時', 'time, hour', 'ジ', 'とき', '日', 'sun', 10, 't', 'Sun (日) + temple (寺) — temple bells mark the sun’s hours.', '時間|じかん|time, duration;時々|ときどき|sometimes'],
	['fun', '分', 'minute, part, understand', 'ブン,フン', 'わ(かる),わ(ける)', '刀', 'sword', 4, 't', 'A sword (刀) slicing something cleanly into eight (八) parts — to divide or understand.', '分かる|わかる|to understand;半分|はんぶん|half'],
	['ima', '今', 'now', 'コン,キン', 'いま', '人', 'person / roof', 4, 't', 'A roof capturing the present moment right under it.', '今日|きょう|today;今週|こんしゅう|this week'],
	['mae', '前', 'before, in front', 'ゼン', 'まえ', '刀', 'sword', 9, 't', 'Cutting (刂) the front of a boat under the moon (月).', '名前|なまえ|name;午前|ごぜん|morning, A.M.'],
	['ato', '後', 'after, behind', 'ゴ,コウ', 'あと,うし(ろ)', '彳', 'step / go', 9, 't', 'Walking (彳) with a thread (糸) trailing behind your feet (夂).', '午後|ごご|afternoon, P.M.;後ろ|うしろ|behind, back'],
	// Nature & Elements
	['yama', '山', 'mountain', 'サン', 'やま', '山', 'mountain', 3, 'n', 'Three mountain peaks rising against the horizon.', '富士山|ふじさん|Mt. Fuji;火山|かざん|volcano'],
	['kawa', '川', 'river', 'セン', 'かわ', '川', 'river', 3, 'n', 'Three streams of water flowing downward.', '山川|やまかわ|mountains and rivers'],
	['mizu', '水', 'water', 'スイ', 'みず', '水', 'water', 4, 'n', 'A central stream splashing droplets outward on both sides.', '水曜日|すいようび|Wednesday;水泳|すいえい|swimming'],
	['hi', '火', 'fire', 'カ', 'ひ', '火', 'fire', 4, 'n', 'A campfire with sparks flickering off both sides.', '火曜日|かようび|Tuesday;花火|はなび|fireworks (flower-fire)'],
	['ki', '木', 'tree, wood', 'モク,ボク', 'き', '木', 'tree', 4, 'n', 'A trunk with branches spreading out and roots below.', '木曜日|もくようび|Thursday;大木|たいぼく|large tree'],
	['ame', '雨', 'rain', 'ウ', 'あめ', '雨', 'rain', 8, 'n', 'Four raindrops falling down inside a window frame under the sky.', '大雨|おおあめ|heavy rain;梅雨|つゆ|rainy season'],
	['ten', '天', 'heaven, sky', 'テン', 'あま', '大', 'big', 4, 'n', 'One (一) limitless ceiling above a big (大) person — the sky.', '天気|てんき|weather;天国|てんごく|heaven'],
	['sora', '空', 'sky, empty', 'クウ', 'そら,あ(く),から', '穴', 'cave / hole', 8, 'n', 'A vast hole (穴) engineered (工) above — empty open sky.', '空港|くうこう|airport;空気|くうき|air, atmosphere'],
	['umi', '海', 'sea, ocean', 'カイ', 'うみ', '氵', 'water', 9, 'n', 'Water (氵) + every (毎) — where every drop of water gathers.', '海外|かいがい|overseas;海岸|かいがん|coast, beach', 'N4'],
	['hana', '花', 'flower', 'カ', 'はな', '艹', 'grass / plant', 7, 'n', 'Grass (艹) that transforms (化) into a colorful bloom.', '花見|はなみ|cherry blossom viewing;生け花|いけばな|flower arrangement'],
	// People & Body
	['hito', '人', 'person', 'ジン,ニン', 'ひと', '人', 'person', 2, 'p', 'Two legs striding forward.', '日本人|にほんじん|Japanese person;大人|おとな|adult'],
	['ko', '子', 'child', 'シ', 'こ', '子', 'child', 3, 'p', 'A swaddled baby with arms outstretched.', '子ども|こども|child;電子|でんし|electron'],
	['onna', '女', 'woman, female', 'ジョ', 'おんな', '女', 'woman', 3, 'p', 'A graceful kneeling silhouette.', '女の人|おんなのひと|woman;彼女|かのじょ|she, girlfriend'],
	['otoko', '男', 'man, male', 'ダン,ナン', 'おとこ', '田', 'rice field', 7, 'p', 'Power (力) working in the rice field (田).', '男の子|おとこのこ|boy;男性|だんせい|male, man'],
	['me', '目', 'eye', 'モク', 'め', '目', 'eye', 5, 'p', 'An eye turned vertically so it fits neatly in a square.', '目的|もくてき|purpose, goal;一番目|いちばんめ|first (ordinal)'],
	['kuchi', '口', 'mouth, opening', 'コウ,ク', 'くち', '口', 'mouth', 3, 'p', 'A wide-open mouth.', '入口|いりぐち|entrance;人口|じんこう|population'],
	['te', '手', 'hand', 'シュ', 'て', '手', 'hand', 4, 'p', 'Fingers and palm hooked downward.', '手紙|てがみ|letter;上手|じょうず|skillful'],
	['kokoro', '心', 'heart, mind, spirit', 'シン', 'こころ', '心', 'heart', 4, 'p', 'A beating heart with three droplets of emotion.', '安心|あんしん|relief, peace of mind;心配|しんぱい|worry', 'N4'],
	['tomo', '友', 'friend', 'ユウ', 'とも', '又', 'right hand', 4, 'p', 'Two hands clasping each other in friendship.', '友達|ともだち|friend;友人|ゆうじん|friend (formal)'],
	// Core Actions
	['iku', '行', 'go, carry out', 'コウ,ギョウ', 'い(く),おこな(う)', '行', 'go / crossroads', 6, 'a', 'A four-way street intersection where travelers go.', '行く|いく|to go;旅行|りょこう|travel, trip'],
	['kuru', '来', 'come, next', 'ライ', 'く(る)', '木', 'tree', 7, 'a', 'A wheat stalk coming up into full harvest.', '来る|くる|to come;来週|らいしゅう|next week'],
	['miru', '見', 'see, look', 'ケン', 'み(る),み(せる)', '見', 'see', 7, 'a', 'A giant eye (目) walking around on two legs (儿).', '見る|みる|to see, watch;意見|いけん|opinion (mind’s view)'],
	['taberu', '食', 'eat, food', 'ショク', 'た(べる)', '食', 'eat', 9, 'a', 'A roof (𠆢) over good (良) food on a table.', '食べる|たべる|to eat;食事|しょくじ|meal'],
	['nomu', '飲', 'drink', 'イン', 'の(む)', '飠', 'food', 12, 'a', 'Food radical (飠) + yawning mouth (欠) gulping a drink.', '飲む|のむ|to drink;飲み物|のみもの|beverage'],
	['kiku', '聞', 'hear, listen, ask', 'ブン,モン', 'き(く)', '耳', 'ear', 14, 'a', 'An ear (耳) pressed right up to a gate (門) to listen.', '聞く|きく|to listen, ask;新聞|しんぶん|newspaper'],
	['yomu', '読', 'read', 'ドク', 'よ(む)', '言', 'speech', 14, 'a', 'Words (言) sold (売) in a bookstore for you to read.', '読む|よむ|to read;読書|どくしょ|reading books'],
	['kaku', '書', 'write, document', 'ショ', 'か(く)', '曰', 'say', 10, 'a', 'A brush held over a page of spoken words (曰).', '書く|かく|to write;辞書|じしょ|dictionary'],
	['hanasu', '話', 'speak, story', 'ワ', 'はな(す),はなし', '言', 'speech', 13, 'a', 'Words (言) moving off the tongue (舌).', '話す|はなす|to speak;電話|でんわ|telephone'],
	['kau', '買', 'buy', 'バイ', 'か(う)', '貝', 'shell / money', 12, 'a', 'A shopping net (罒) scooping up shell currency (貝).', '買う|かう|to buy;買い物|かいもの|shopping'],
	['yasumu', '休', 'rest, holiday', 'キュウ', 'やす(む)', '亻', 'person', 6, 'a', 'A person (亻) leaning back against a shady tree (木) to rest.', '休む|やすむ|to rest, be absent;休日|きゅうじつ|holiday'],
	['omou', '思', 'think, feel', 'シ', 'おも(う)', '心', 'heart', 9, 'a', 'A brain/field (田) resting directly over the heart (心).', '思う|おもう|to think;思い出|おもいで|memory', 'N4'],
	// Adjectives & Qualities
	['ookii', '大', 'big, great', 'ダイ,タイ', 'おお(きい)', '大', 'big', 3, 'q', 'A person (人) stretching both arms wide to show how big.', '大学|だいがく|university;大切|たいせつ|important'],
	['chiisai', '小', 'small, little', 'ショウ', 'ちい(さい),こ', '小', 'small', 3, 'q', 'Tiny pebbles split apart by a vertical line.', '小学校|しょうがっこう|elementary school;小説|しょうせつ|novel'],
	['atarashii', '新', 'new', 'シン', 'あたら(しい)', '斤', 'axe', 13, 'q', 'Standing (立) by a tree (木) with an axe (斤) to cut fresh, new timber.', '新しい|あたらしい|new;新幹線|しんかんせん|bullet train'],
	['furui', '古', 'old (things)', 'コ', 'ふる(い)', '口', 'mouth', 5, 'q', 'Stories passed down through ten (十) generations of mouths (口).', '古い|ふるい|old;中古|ちゅうこ|secondhand'],
	['takai', '高', 'tall, high, expensive', 'コウ', 'たか(い)', '高', 'tall', 10, 'q', 'A multi-story watchtower rising high above the gate.', '高校|こうこう|high school;最高|さいこう|the best, highest'],
	['yasui', '安', 'cheap, safe, peaceful', 'アン', 'やす(い)', '宀', 'roof', 6, 'q', 'A woman (女) safe and calm under a roof (宀).', '安い|やすい|cheap;安全|あんぜん|safety'],
	['akarui', '明', 'bright, clear, next', 'メイ', 'あか(るい),あ(ける)', '日', 'sun', 8, 'q', 'Sun (日) and moon (月) shining side by side — unmistakable brightness.', '明日|あした|tomorrow;説明|せつめい|explanation', 'N4'],
	['hayai', '早', 'early, fast', 'ソウ', 'はや(い)', '日', 'sun', 6, 'q', 'The sun (日) just rising above a ten-foot (十) treetop at dawn.', '早い|はやい|early;早朝|そうちょう|early morning', 'N4'],
	// Places & Daily Life
	['gaku', '学', 'study, learning', 'ガク', 'まな(ぶ)', '子', 'child', 8, 'l', 'A child (子) under a schoolhouse roof with sparks of knowledge above.', '学生|がくせい|student;学校|がっこう|school'],
	['sei', '生', 'life, birth, raw', 'セイ,ショウ', 'い(きる),う(まれる),なま', '生', 'life', 5, 'l', 'A fresh sprout pushing up through layers of soil.', '先生|せんせい|teacher (born before);生活|せいかつ|daily life'],
	['hon', '本', 'book, origin, true', 'ホン', 'もと', '木', 'tree', 5, 'l', 'A tree (木) with a mark at its root — the origin (and paper for books).', '日本|にほん|Japan;本当|ほんとう|truth, really'],
	['go-lang', '語', 'language, word', 'ゴ', 'かた(る)', '言', 'speech', 14, 'l', 'Speech (言) + five (五) mouths (口) conversing in a shared language.', '日本語|にほんご|Japanese language;英語|えいご|English language'],
	['eki', '駅', 'station', 'エキ', '', '馬', 'horse', 14, 'l', 'Historically a horse (馬) relay post — today a train station.', '駅前|えきまえ|in front of the station;東京駅|とうきょうえき|Tokyo Station'],
	['kuruma', '車', 'car, vehicle, wheel', 'シャ', 'くるま', '車', 'cart / vehicle', 7, 'l', 'Top-down view of a cart with an axle running through two wheels.', '電車|でんしゃ|train (electric vehicle);自転車|じてんしゃ|bicycle'],
	['den', '電', 'electricity', 'デン', '', '雨', 'rain', 13, 'l', 'Rainclouds (雨) shooting a bolt of lightning below.', '電気|でんき|electricity, light;電話|でんわ|telephone'],
	['ie', '家', 'house, family', 'カ,ケ', 'いえ,うち', '宀', 'roof', 10, 'l', 'A prized pig (豕) kept safely under a roof (宀) — home and hearth.', '家族|かぞく|family;作家|さっか|author, writer', 'N4'],
	['michi', '道', 'road, way, path', 'ドウ', 'みち', '辶', 'walk / road', 12, 'l', 'A head/neck (首) leading the way along a winding road (辶).', '道具|どうぐ|tool;書道|しょどう|calligraphy (way of writing)', 'N4'],
	['kuni', '国', 'country, nation', 'コク', 'くに', '囗', 'enclosure', 8, 'l', 'A precious jewel (玉) protected inside national borders (囗).', '外国|がいこく|foreign country;国際|こくさい|international'],
	// Additional Core JLPT N5 Kanji
	['roku', '六', 'six', 'ロク', 'むっ(つ)', '八', 'eight', 4, 't', 'A lid over two legs — six.', '六時|ろくじ|6 o’clock'],
	['nana', '七', 'seven', 'シチ', 'なな(つ)', '一', 'one', 2, 't', 'An upside-down 7.', '七月|しちがつ|July'],
	['hachi', '八', 'eight', 'ハチ', 'やっ(つ)', '八', 'eight', 2, 't', 'Two strokes spreading wide — lucky eight.', '八百|はっぴゃく|800'],
	['kyuu', '九', 'nine', 'キュウ,ク', 'ここの(つ)', '乙', 'second', 2, 't', 'A bent elbow reaching for ten — nine.', '九時|くじ|9 o’clock'],
	['sen', '千', 'thousand', 'セン', 'ち', '十', 'ten', 3, 't', 'Ten (十) with a slanted cap — a thousand.', '千円|せんえん|1,000 yen'],
	['man', '万', 'ten thousand', 'マン,バン', '', '一', 'one', 3, 't', 'A sweeping stride covering ten thousand steps.', '一万円|いちまんえん|10,000 yen'],
	['en', '円', 'yen, circle', 'エン', 'まる(い)', '冂', 'border', 4, 't', 'A round coin framed in a box — yen.', '百円|ひゃくえん|100 yen'],
	['han', '半', 'half', 'ハン', 'なか(ば)', '十', 'ten', 5, 't', 'A line slicing cleanly down the middle — half.', '三時半|さんじはん|3:30'],
	['shuu', '週', 'week', 'シュウ', '', '辶', 'road', 11, 't', 'A full cycle (周) along the road (辶) — one week.', '今週|こんしゅう|this week'],
	['mai', '毎', 'every', 'マイ', '', '毋', 'mother', 6, 't', 'A person (𠂉) over mother (母) — every single day.', '毎日|まいにち|every day'],
	['go-noon', '午', 'noon', 'ゴ', '', '十', 'ten', 4, 't', 'A sundial shadow pointing straight at noon.', '午前|ごぜん|A.M.;午後|ごご|P.M.'],
	['kin', '金', 'gold, money, Friday', 'キン,コン', 'かね', '金', 'metal/gold', 8, 'n', 'Gold nuggets glittering under a mine roof.', 'お金|おかね|money'],
	['tsuchi', '土', 'earth, soil, Saturday', 'ド,ト', 'つち', '土', 'earth', 3, 'n', 'A sprout rising from flat ground.', '土曜日|どようび|Saturday'],
	['ue', '上', 'up, above', 'ジョウ', 'うえ,あ(がる)', '一', 'one', 3, 'l', 'A pointer standing above the baseline.', '上手|じょうず|skillful'],
	['shita', '下', 'down, below', 'カ,ゲ', 'した,さ(がる)', '一', 'one', 3, 'l', 'A pointer hanging below the baseline.', '地下鉄|ちかてつ|subway'],
	['naka', '中', 'inside, middle', 'チュウ', 'なか', '丨', 'line', 4, 'l', 'A line piercing dead center through a box.', '中国|ちゅうごく|China'],
	['soto', '外', 'outside, foreign', 'ガイ', 'そと', '夕', 'evening', 5, 'l', 'Evening (夕) outside by the divining rod (卜).', '外国|がいこく|foreign country'],
	['migi', '右', 'right (direction)', 'ウ,ユウ', 'みぎ', '口', 'mouth', 5, 'l', 'Your right hand brings food to your mouth (口).', '右側|みぎがわ|right side'],
	['hidari', '左', 'left (direction)', 'サ', 'ひだり', '工', 'craft', 5, 'l', 'Left hand holds the carpenter’s square (工).', '左手|ひだりて|left hand'],
	['higashi', '東', 'east', 'トウ', 'ひがし', '木', 'tree', 8, 'l', 'The sun (日) rising behind a tree (木) in the east.', '東京|とうきょう|Tokyo'],
	['nishi', '西', 'west', 'セイ,サイ', 'にし', '西', 'west', 6, 'l', 'A bird settling into its nest as the sun sets in the west.', '西口|にしぐち|west exit'],
	['minami', '南', 'south', 'ナン', 'みなみ', '十', 'ten', 9, 'l', 'Warm southern pavilion facing the sun.', '南口|みなみぐち|south exit'],
	['kita', '北', 'north', 'ホク', 'きた', '匕', 'spoon/person', 5, 'l', 'Two people sitting back-to-back against the cold north wind.', '北海道|ほっかいどう|Hokkaido'],
	['chichi', '父', 'father', 'フ', 'ちち', '父', 'father', 4, 'p', 'Crossed axes of the household father.', 'お父さん|おとうさん|father'],
	['haha', '母', 'mother', 'ボ', 'はは', '毋', 'mother', 5, 'p', 'A nurturing mother cradling her child.', 'お母さん|おかあさん|mother'],
	['saki', '先', 'ahead, previous', 'セン', 'さき', '儿', 'legs', 6, 'p', 'Legs (儿) stepping ahead.', '先生|せんせい|teacher'],
	['kou', '校', 'school', 'コウ', '', '木', 'tree', 10, 'l', 'Wooden (木) building where students mingle (交) — school.', '学校|がっこう|school'],
	['hairu', '入', 'enter', 'ニュウ', 'はい(る),い(れる)', '入', 'enter', 2, 'a', 'Stepping inward through a doorway (note the right stroke tops the left).', '入口|いりぐち|entrance'],
	['deru', '出', 'exit, go out', 'シュツ', 'で(る),だ(す)', '凵', 'open box', 5, 'a', 'Two mountains stacked — climbing out into the open.', '出口|でぐち|exit'],
	['tatsu', '立', 'stand', 'リツ', 'た(つ)', '立', 'stand', 5, 'a', 'A person standing firmly on the ground.', '立つ|たつ|to stand'],
	['iu', '言', 'say, word', 'ゲン,ゴン', 'い(う),こと', '言', 'speech', 7, 'a', 'Sound waves rising above an open mouth (口).', '言葉|ことば|word, language'],
	['nagai', '長', 'long, chief', 'チョウ', 'なが(い)', '長', 'long', 8, 'q', 'Long flowing hair of an elder.', '長い|ながい|long'],
	['shiroi', '白', 'white', 'ハク', 'しろ(い)', '白', 'white', 5, 'q', 'A ray of bright white light off the sun (日).', '白い|しろい|white'],
	['ooi', '多', 'many, much', 'タ', 'おお(い)', '夕', 'evening', 6, 'q', 'Two moons/evenings (夕) stacked — many.', '多い|おおい|many'],
	['sukunai', '少', 'few, little', 'ショウ', 'すく(ない),すこ(し)', '小', 'small', 4, 'q', 'Small (小) sliced even smaller — a little.', '少し|すこし|a little']
];

export const KANJI_LIST: KanjiItem[] = ROWS.map(
	([id, char, meaning, on, kun, radical, radicalMeaning, strokes, g, mnemonic, compounds, jlpt]) => ({
		id: `k-${id}`,
		char,
		meaning,
		onyomi: split(on),
		kunyomi: split(kun),
		radical,
		radicalMeaning,
		strokes,
		jlpt: jlpt ?? 'N5',
		group: G[g],
		mnemonic,
		compounds: mkCompounds(compounds)
	})
);
