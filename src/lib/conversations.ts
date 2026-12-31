import { FLUENCY_PATH } from '$lib/data/path';
import { notifyStoreChanged } from '$lib/cloudSync';
import type { PathProgress } from '$lib/pathStore';
import { extractXmlJson, readLocalJson, writeLocalJson } from '$lib/utils';

export interface ConversationMessage {
	id: string;
	role: 'user' | 'assistant';
	content: string;
	englishGloss?: string;
	coachTip?: string;
	timestamp: number;
}

export interface OfflineDialogueTurn {
	partnerJp: string;
	englishGloss: string;
	nudge: string;
	checkHint?: string;
	expect?: RegExp;
}

export interface ConversationScenario {
	id: string;
	kind: 'mandatory' | 'free';
	jlpt: 'N5' | 'N4';
	order: number;
	title: string;
	jp: string;
	partnerName: string;
	partnerRole: string;
	setting: string;
	summary: string;
	/** Unit order that must be mastered before this milestone becomes due (0 for always-available free practice). */
	requiredAfterUnitOrder: number;
	/** Next unit order held until this mandatory conversation is completed (null if capstone/free). */
	blocksUnitOrder: number | null;
	minTurns: number;
	missions: string[];
	starterPhrases: string[];
	offlineScript: OfflineDialogueTurn[];
}

export interface ConversationCompletion {
	completedAt: number;
	turns: number;
	summary: string;
	objectivesMet: number[];
}

export interface ConversationState {
	completed: Record<string, ConversationCompletion>;
	threads: Record<string, ConversationMessage[]>;
	objectivesByScenario: Record<string, number[]>;
	autoSpeak: boolean;
	showGlossDefault: boolean;
}

const STORAGE_KEY = 'nihongo:conversations:v1';

export const CONVERSATION_SCENARIOS: ConversationScenario[] = [
	{
		id: 'conv-1-cafe-intro',
		kind: 'mandatory',
		jlpt: 'N5',
		order: 1,
		title: 'Meeting a Classmate at a Café',
		jp: 'カフェで はじめての あいさつ',
		partnerName: 'さくら',
		partnerRole: 'Japanese classmate at a local café',
		setting: 'You sit down next to Sakura at a quiet café near campus. Introduce yourself and chat using pure kana copula sentences.',
		summary: 'Mandatory after Unit 6 · Pure kana back-and-forth using だ/です, か questions, and negative/past copula.',
		requiredAfterUnitOrder: 6,
		blocksUnitOrder: 7,
		minTurns: 4,
		missions: [
			'Introduce yourself with わたしは 〜です',
			'Answer a yes/no ですか question naturally',
			'Use a negative or past copula (じゃありません / でした)',
			'Ask さくら a simple question back with 〜ですか'
		],
		starterPhrases: [
			'はじめまして。わたしは [なまえ] です。',
			'はい、がくせいです。',
			'いいえ、にほんじんじゃありません。',
			'さくらさんは せんせいですか。'
		],
		offlineScript: [
			{ partnerJp: 'こんにちは！ はじめまして。わたしは さくらです。おなまえは なんですか。', englishGloss: 'Hello! Nice to meet you. I am Sakura. What is your name?', nudge: 'Try: はじめまして。わたしは [your name] です。', expect: /です|だ|わたし|はじめまして/i, checkHint: 'Remember to end polite noun sentences with です (e.g. わたしは アレックスです).' },
			{ partnerJp: 'よろしく おねがいします！ あなたは がくせいですか、それとも かいしゃいんですか。', englishGloss: 'Nice to meet you! Are you a student, or a company employee?', nudge: 'Try: はい、がくせいです。 or いいえ、がくせいじゃありません。かいしゃいんです。', expect: /がくせい|かいしゃいん|せんせい|です|じゃありません|ではありません|じゃない/i, checkHint: 'Answer with がくせいです (student), かいしゃいんです (employee), or じゃありません (am not).' },
			{ partnerJp: 'そうですか！ わたしは だいがくの がくせいです。きのうは やすみでした。あなたは にほんじんですか。', englishGloss: 'I see! I am a university student. Yesterday was a day off. Are you Japanese?', nudge: 'Try: いいえ、にほんじんじゃありません。[Nationality/Country] です。さくらさんは せんせいでしたか。', expect: /じゃありません|ではありません|じゃない|でした|です|いいえ|はい/i, checkHint: 'Use じゃありません (am not) or でした (was) — pure kana!' },
			{ partnerJp: 'なるほど！ わたしの ともだちも いま がくせいですよ。なにか わたしに しつもんが ありますか？（たとえば「〜ですか」）', englishGloss: 'I see! My friend is also a student now. Do you have a question for me? (e.g. using 〜ですか)', nudge: 'Ask Sakura anything using 〜ですか (e.g., さくらさんは にほんじんですか。).', expect: /か[？?。]?$|ですか|なん|どこ|だれ/i, checkHint: 'Turn any です statement into a question by adding か at the end (〜ですか).' },
			{ partnerJp: 'はい、わたしは にほんじんですよ！ たくさん はなせて うれしかったです。また あいましょうね！', englishGloss: 'Yes, I am Japanese! It was great chatting with you. Let’s talk again!', nudge: '' }
		]
	},
	{
		id: 'conv-2-daily-plans',
		kind: 'mandatory',
		jlpt: 'N5',
		order: 2,
		title: 'Daily Routine & Weekend Plans',
		jp: 'まいにちと じかんの はなし',
		partnerName: 'けんじ',
		partnerRole: 'Study partner catching up over coffee',
		setting: 'Kenji asks about your daily schedule, where you study or eat, what you did yesterday, and what time you do things.',
		summary: 'Mandatory after Unit 8 · Practice particles (は/が/を/に/へ/で), clock times, and polite present & past verbs (ます/ました).',
		requiredAfterUnitOrder: 8,
		blocksUnitOrder: 9,
		minTurns: 4,
		missions: [
			'Say a time with 〜じに (e.g., 七時に)',
			'Describe an action + venue using 〜で and 〜を 〜ます',
			'Share something you did yesterday with きのう 〜ました',
			'Ask けんじ a question about his routine'
		],
		starterPhrases: [
			'まいにち 七時に おきます。',
			'としょかんで ほんを よみます。',
			'きのう カフェで コーヒーを のみました。',
			'けんじさんは どこで べんきょうしますか。'
		],
		offlineScript: [
			{ partnerJp: 'やあ！ げんきですか。まいにち なんじに おきますか。', englishGloss: 'Hey! How are you? What time do you wake up every day?', nudge: 'Try: まいにち しちじに おきます。(I wake up at 7:00 every day.)', expect: /じ|時|ます|おき|ね/i, checkHint: 'Pair clock time with に (e.g., しちじに / 七時に) and end with 〜ます.' },
			{ partnerJp: 'いいですね！ いつも どこで にほんごを べんきょうしますか。', englishGloss: 'Nice! Where do you usually study Japanese?', nudge: 'Use で for the action venue: いえで / としょかんで べんきょうします。', expect: /で|ます|いえ|としょかん|カフェ|がっこう|かいしゃ/i, checkHint: 'Remember: use で (not に) for the venue where an action happens (いえで べんきょうします).' },
			{ partnerJp: 'ぼくは としょかんで よく ほんを よみますよ。きのうは なにを しましたか。', englishGloss: 'I often read books at the library. What did you do yesterday?', nudge: 'Use past polite 〜ました: きのう コーヒーを のみました / ほんを よみました。', expect: /ました|ませんでした|でした/i, checkHint: 'For yesterday (きのう), use polite past 〜ました or 〜ませんでした!' },
			{ partnerJp: 'たのしそうですね！ ぼくの まいにちに ついて なにか ききたい ことは ありますか？', englishGloss: 'Sounds fun! Do you want to ask me anything about my daily routine?', nudge: 'Ask Kenji a question with 〜ますか (e.g., けんじさんは なにを たべますか。).', expect: /か[？?。]?$|ますか|ましたか|なんじ|どこ|なに/i, checkHint: 'Try asking with なんじに / どこで / なにを + 〜ますか.' },
			{ partnerJp: 'ぼくは まいあさ 八時に コーヒーを のんでから、でんしゃで がっこうへ いきます。きょうは ありがとう！', englishGloss: 'Every morning I drink coffee at 8:00 and take the train to school. Thanks for chatting today!', nudge: '' }
		]
	},
	{
		id: 'conv-3-station-favors',
		kind: 'mandatory',
		jlpt: 'N5',
		order: 3,
		title: 'Polite Requests & Exploring Shibuya',
		jp: 'おねがいと せつめい',
		partnerName: 'みき',
		partnerRole: 'Friend showing you around a neighborhood shop',
		setting: 'You are exploring shops and cafés with Miki. Make polite requests, ask permission, describe things with い/な adjectives, and say what you want to do.',
		summary: 'Mandatory after Unit 10 · Practice て-form (てください/てもいい/ている), 〜たいです, and い/な adjectives.',
		requiredAfterUnitOrder: 10,
		blocksUnitOrder: 11,
		minTurns: 5,
		missions: [
			'Express something you want to do with 〜たいです',
			'Make a polite request with 〜てください',
			'Ask permission with 〜てもいいですか',
			'Describe something with an い- or な-adjective (e.g. 高い / きれい)'
		],
		starterPhrases: [
			'つめたい コーヒーを 飲みたいです。',
			'ゆっくり 話してください。',
			'ここで しゃしんを とっても いいですか。',
			'この みせは きれいですね。'
		],
		offlineScript: [
			{ partnerJp: 'わあ、ここが おすすめの カフェですよ！ いま なにを 食べたり 飲んだり したいですか。', englishGloss: 'Whoa, this is the café I recommended! What do you want to eat or drink right now?', nudge: 'Use 〜たいです: コーヒーを 飲みたいです / パンを 食べたいです。', expect: /たい|ほしい|ます|です/i, checkHint: 'Attach たいです to the verb ます-stem (飲む → 飲みたいです, 食べる → 食べたいです).' },
			{ partnerJp: 'いいですね！ メニューは ちょっと むずかしいですか？ なにか おねがいが あったら「〜てください」で いってくださいね。', englishGloss: 'Sounds good! Is the menu a little tricky? If you need a favor, ask using 〜てください.', nudge: 'Try: ゆっくり 話してください / もう いちど いってください / みずを ください。', expect: /ください|て|で/i, checkHint: 'Use Verb て-form + ください (e.g., ゆっくり 話してください).' },
			{ partnerJp: 'もちろん、だいじょうぶですよ！ この みせ、どう おもいますか？（おおきい・きれい・やすい など）', englishGloss: 'Of course, no problem! What do you think of this shop? (big, clean, cheap, etc.)', nudge: 'Use an い- or な-adjective: きれいです / 安くて おいしいです / しずかです。', expect: /い|きれい|しずか|すき|おおき|ちいさ|たか|やす|あたらし|ふる/i, checkHint: 'Remember: きれい is a な-adjective (きれいです / きれいじゃないです).' },
			{ partnerJp: 'ほんとうですね！ ほかに なにか したい ことが あれば「〜てもいいですか」で きいてみて ください。', englishGloss: 'True! If there is something else you want to do here, try asking permission with 〜てもいいですか.', nudge: 'Try: ここに すわっても いいですか / しゃしんを とっても いいですか。', expect: /もいい|ても|でも|いいですか/i, checkHint: 'Permission uses Verb て-form + もいいですか (e.g., 見ても いいですか).' },
			{ partnerJp: 'ええ、いいですよ！ ところで、いま にほんごを どのくらい べんきょうして いますか。', englishGloss: 'Sure, go ahead! By the way, how long have you been studying Japanese?', nudge: 'Use 〜ています (e.g., まいにち にほんごを べんきょうして います。).', expect: /てい|てる|ます|です|まいにち|にほんご/i, checkHint: 'Ongoing habit/state uses Verb て-form + います (べんきょうして います).' },
			{ partnerJp: 'すごいですね！ て形も 形容詞も すごく しぜんでしたよ。つぎの ステップも がんばりましょう！', englishGloss: 'Awesome! Your て-form and adjectives sounded super natural. Keep pushing into the next step!', nudge: '' }
		]
	},
	{
		id: 'conv-4-n5-tokyo-day',
		kind: 'mandatory',
		jlpt: 'N5',
		order: 4,
		title: 'A Day Out in Tokyo (N5 Capstone)',
		jp: '東京の いちにち（N5総仕上げ）',
		partnerName: 'たなかさん',
		partnerRole: 'Friendly Tokyo host planning a day trip with you',
		setting: 'Plan a full day out in Tokyo with Tanaka-san using everything in JLPT N5: reasons, contrast, comparisons, sequence, ability, and existence.',
		summary: 'Mandatory N5 Capstone after Unit 12 · Full spontaneous N5 dialogue required alongside the N5 Mock Final to unlock JLPT N4.',
		requiredAfterUnitOrder: 12,
		blocksUnitOrder: null,
		minTurns: 5,
		missions: [
			'Give a reason with から or contrast with けど',
			'Make a comparison (より / いちばん) or state ability (ことができます)',
			'Sequence two actions (まえに / あとで) or list with 〜たり〜たり',
			'Use existence いる (animate) or ある (inanimate) with に'
		],
		starterPhrases: [
			'電車のほうが 安いですから、電車で 行きましょう。',
			'日本語を すこし 話すことが できます。',
			'食べるまえに、手を 洗います。',
			'駅の まえに きれいな 公園が あります。'
		],
		offlineScript: [
			{ partnerJp: 'こんにちは！ あした 東京を あるきましょう。電車と 車と、どちらのほうが いいと おもいますか。なぜですか。', englishGloss: 'Hello! Let’s walk around Tokyo tomorrow. Between train and car, which is better and why?', nudge: 'Combine より/のほうが + から: 車より 電車のほうが やすいですから。', expect: /から|けど|より|ほうが|電車|車/i, checkHint: 'Use A より B のほうが〜 for comparisons and から for "because".' },
			{ partnerJp: 'たしかに、電車は はやくて べんりですね！ にほんごは どのくらい 話すことが できますか。', englishGloss: 'True, trains are fast and convenient! How much Japanese can you speak?', nudge: 'Use 〜ことが できます: すこし にほんごを 話すことが できます。', expect: /できます|できる|はなす|よむ|すこし|にほんご/i, checkHint: 'Ability uses dictionary form + ことが できます (話すことが できます).' },
			{ partnerJp: 'じょうずですよ！ ひるごはんを 食べるまえに、なにを したいですか。食べたあとで どこへ 行きましょうか。', englishGloss: 'You’re doing well! What do you want to do before eating lunch, and where shall we go after eating?', nudge: 'Use V-る まえに and V-た あとで: 食べるまえに 公園へ 行って、食べたあとで みせを 見たいです。', expect: /まえに|あとで|たい|ます/i, checkHint: 'まえに takes dictionary form (食べるまえに); あとで takes た-form (食べたあとで).' },
			{ partnerJp: 'いい けいかくですね！ 駅の ちかくに なにか おもしろい ところや ともだちは いますか・ありますか。', englishGloss: 'Great plan! Are there interesting places or friends near the station?', nudge: 'Remember: inanimate → に〜が あります, animate → に〜が います.', expect: /あります|います|ある|いる/i, checkHint: 'Use に + が + あります for places/things, and に + が + います for people/animals.' },
			{ partnerJp: 'さいごに、やすみの 日は いつも どんな ことを していますか？（「〜たり〜たり します」で おしえてください）', englishGloss: 'Lastly, what kinds of things do you usually do on days off? (Tell me using 〜たり〜たり します.)', nudge: 'Try: 本を 読んだり、おんがくを 聞いたり します。', expect: /たり|ます|です/i, checkHint: 'List representative actions with V-た + り, V-た + り します (読んだり 聞いたり します).' },
			{ partnerJp: 'すばらしい！ N5の ぶんぽうで しぜんに 会話が できましたね。いよいよ JLPT N4の せかいへ すすみましょう！', englishGloss: 'Wonderful! You held a natural conversation using full N5 grammar. Time to step into JLPT N4!', nudge: '' }
		]
	},
	// ── STAGE 2: JLPT N4 CONVERSATIONS ──
	{
		id: 'conv-n4-gifts',
		kind: 'mandatory',
		jlpt: 'N4',
		order: 5,
		title: 'Gifts, Perspective & Experiences',
		jp: 'プレゼントと けいけん（N4①）',
		partnerName: 'ゆうき',
		partnerRole: 'Close Japanese friend after a birthday party',
		setting: 'Chat with Yuki about gifts people gave/received, things you can do now, and books/movies you enjoyed using relative clauses.',
		summary: 'N4 Phase 1 Conversation · Practice あげる/もらう/くれる, relative clauses (昨日買った本), and potential forms.',
		requiredAfterUnitOrder: 12,
		blocksUnitOrder: null,
		minTurns: 4,
		missions: [
			'Use くれる or もらう with accurate speaker perspective',
			'Describe a noun with a relative clause (e.g., 友だちが くれた 本)',
			'Use a potential verb form (話せる / 読める / 食べられる)'
		],
		starterPhrases: [
			'友だちが わたしに 本を くれました。',
			'きのう 買った コーヒーは おいしかったです。',
			'少しずつ 漢字が 読めるように なりました。'
		],
		offlineScript: [
			{ partnerJp: 'たんじょうび おめでとう！ だれかが すてきな プレゼントを くれましたか。', englishGloss: 'Happy birthday! Did someone give you a nice present?', nudge: 'Use 〜が わたしに 〜を くれました or 〜に 〜を もらいました。', expect: /くれ|もら|あげ/i, checkHint: 'When someone gives TO YOU, use くれる (友だちが くれました) or もらう (友だちに もらいました).' },
			{ partnerJp: 'へえ、いいね！ それって どんな もの？ 修飾（たとえば「日本で買った〜」）で おしえて！', englishGloss: 'Oh nice! What kind of thing is it? Tell me using a modifier clause (like "the ~ I bought in Japan")!', nudge: 'Put a plain clause right before the noun: 友だちが 作った りょうり / きのう 買った 本.', expect: /た|る|い|の/i, checkHint: 'Place the plain-form modifying clause directly BEFORE the noun (昨日買った本).' },
			{ partnerJp: 'すてきだね！ さいきん 日本語で どんな ことが できるように なりましたか？（可能形で！）', englishGloss: 'Lovely! Lately what have you become able to do in Japanese? (Try potential form!)', nudge: 'Try: 漢字が 読めます / 日本語で 話せます / 映画が 分かります。', expect: /える|ける|せる|てる|ねる|める|れる|でき/i, checkHint: 'Godan potential shifts u→e+る (読む→読める, 話す→話せる); Ichidan adds られる (食べられる).' },
			{ partnerJp: 'つぎの やすみに どこか 行こうと 思っていますか？', englishGloss: 'Are you thinking of going somewhere on the next break?', nudge: 'Use volitional + と思っています (e.g., 京都へ 行こうと 思っています。).', expect: /よう|おう|つもり|たい|ます/i, checkHint: 'Use volitional form (行こう / 食べよう) + と思っています for plans.' },
			{ partnerJp: 'いいね！ N4の 授受動詞と 修飾が ばっちり だったよ！', englishGloss: 'Awesome! Your N4 giving/receiving verbs and relative clauses were spot on!', nudge: '' }
		]
	},
	{
		id: 'conv-n4-trouble',
		kind: 'mandatory',
		jlpt: 'N4',
		order: 6,
		title: 'Explaining an Unexpected Mix-Up',
		jp: 'ハプニングの せつめい（N4②）',
		partnerName: 'さとうさん',
		partnerRole: 'Coworker checking in after a hectic morning',
		setting: 'Explain a morning mishap using transitive vs intransitive pairs, unexpected contrast (のに), soft reason (ので), and expectation/inference (はず / そうだ).',
		summary: 'N4 Phase 2 Conversation · Practice 自他動詞 (開ける/開く, 消す/消える), のに/ので, and はず/そうだ.',
		requiredAfterUnitOrder: 12,
		blocksUnitOrder: null,
		minTurns: 4,
		missions: [
			'Use a transitive/intransitive pair accurately (を vs が)',
			'Express unexpected contrast with のに',
			'Give an expectation or sensory guess with はず or そうだ'
		],
		starterPhrases: [
			'はやく 出たのに、電車が おくれました。',
			'電気が 消えて いました。',
			'あしたは 雨が 降りそうです。'
		],
		offlineScript: [
			{ partnerJp: 'おつかれさまです！ けさ たいへんだった みたいですね。なにが あったんですか？（「〜のに」を つかって みてください）', englishGloss: 'Good work! Sounds like this morning was rough. What happened? (Try using のに.)', nudge: 'Try: はやく 起きたのに、電車に のれませんでした。', expect: /のに|ので|けど|から/i, checkHint: 'のに expresses surprise/frustration ("even though...").' },
			{ partnerJp: 'それは たいへんでしたね！ ドアや 電気など、なにが どう なって いましたか？（自他動詞に ちゅうい！）', englishGloss: 'That sounds rough! What state were the doors or lights in? (Watch transitive を vs intransitive が!)', nudge: 'Intransitive state: ドアが 開いて いました / 電気が 消えて いました。', expect: /が|を|開|閉|消|つ/i, checkHint: 'Spontaneous state takes が + intransitive verb (電気が 消えている, ドアが 開いている).' },
			{ partnerJp: 'なるほど。そらの ようすを 見ると、あしたの 天気は どう なりそうですか？', englishGloss: 'I see. Looking at the sky, what does tomorrow’s weather look like it will be?', nudge: 'Use 〜そうです (looks like) or 〜はずです (should be): 雨が 降りそうです。', expect: /そう|はず|よう|かも|でしょう/i, checkHint: 'Attach そうです to a verb ます-stem or adjective stem (降りそうです, 暑そうです).' },
			{ partnerJp: 'きょうの 仕事は 五時までに 終わる はずですか？', englishGloss: 'Should today’s work finish by 5:00?', nudge: 'Answer using はずです / はずがありません / ので.', expect: /はず|ので|から|ます|です/i, checkHint: 'Use plain form + はずです for logical expectation.' },
			{ partnerJp: 'しっかり 説明できましたね！ 自他動詞と N4の 接続、ばっちりです。', englishGloss: 'You explained that cleanly! Your transitivity pairs and N4 connectors are solid.', nudge: '' }
		]
	},
	{
		id: 'conv-n4-formal',
		kind: 'mandatory',
		jlpt: 'N4',
		order: 7,
		title: 'Speaking with Sensei & Workplace Keigo',
		jp: '先生との 敬語・条件会話（N4③）',
		partnerName: 'やまだ先生',
		partnerRole: 'Japanese university professor',
		setting: 'Speak politely with Professor Yamada using conditionals (と/ば/たら/なら), passive/causative expressions, and basic honorific/humble keigo.',
		summary: 'N4 Capstone Conversation · Practice と/ば/たら/なら, passive/causative voice, and 尊敬語・謙譲語.',
		requiredAfterUnitOrder: 12,
		blocksUnitOrder: null,
		minTurns: 4,
		missions: [
			'Choose an appropriate conditional (と / ば / たら / なら)',
			'Use passive (られる) or causative (させる) naturally',
			'Use honorific (いらっしゃる / お〜になる) or humble (まいる / いただく) keigo'
		],
		starterPhrases: [
			'先生、きのう 東京へ いらっしゃいましたか。',
			'来週、わたしが そちらへ まいります。',
			'日本へ 行くなら、京都へ 行ったほうが いいですか。'
		],
		offlineScript: [
			{ partnerJp: 'こんにちは。よく 来ましたね。きのう 雨が ひどかったですが、帰り道は だいじょうぶ でしたか？（受身形で こたえてみて ください）', englishGloss: 'Hello, glad you came. Yesterday’s rain was heavy — was your trip home okay? (Try answering with passive voice.)', nudge: 'Suffering passive: 帰りに 雨に 降られました。', expect: /られ|れ|まし|まし/i, checkHint: 'Suffering passive: 雨に 降られました (got rained on).' },
			{ partnerJp: 'それは たいへんでしたね。もし 日本で べんきょうする なら、どんな ことを してみたいですか？（条件形を つかってみましょう）', englishGloss: 'That must have been tough. If you study in Japan, what would you like to try? (Try a conditional.)', nudge: 'Use たら / なら / ば: 日本へ 行ったら、いろいろな 人と 話したいです。', expect: /たら|なら|ば|と/i, checkHint: 'たら ("once/if"), なら ("given that"), ば (hypothetical), と (automatic consequence).' },
			{ partnerJp: 'すばらしい 目標ですね。来週 わたしの 研究室へ 来る とき、謙譲語（まいる・うかがう・いただく）で 言ってみましょう。', englishGloss: 'A great goal. Try saying you will visit my office next week using humble keigo (まいる / うかがう / いただく).', nudge: 'Try: 来週、研究室へ まいります / うかがいます。', expect: /まいり|うかがい|いただき|おり|いたし/i, checkHint: 'Humble verbs lower your own action: 行く → まいる / うかがう, もらう → いただく.' },
			{ partnerJp: '先生に なにか 尊敬語（いらっしゃる・召し上がる など）で しつもんして みてください。', englishGloss: 'Try asking me a question using honorific keigo (いらっしゃる, 召し上がる, etc.).', nudge: 'Try: 先生は どこへ いらっしゃいますか / コーヒーを 召し上がりますか。', expect: /いらっしゃ|召し上が|ご覧|おっしゃ|なさ/i, checkHint: 'Elevate the listener: いる/行く/来る → いらっしゃる, 食べる/飲む → 召し上がる.' },
			{ partnerJp: 'たいへん よく できました！ 条件形も 敬語も 見事です。N4の 会話力を しっかり 証明しましたね。', englishGloss: 'Excellently done! Both your conditionals and keigo were impressive. You’ve proven solid N4 conversational skill.', nudge: '' }
		]
	},
	// ── OPEN FREE-PRACTICE CONVERSATIONS ──
	{
		id: 'free-cafe',
		kind: 'free',
		jlpt: 'N5',
		order: 101,
		title: 'Order at a Tokyo Café',
		jp: 'カフェで ちゅうもん',
		partnerName: 'てんいん (Café Barista)',
		partnerRole: 'Warm barista at a neighborhood kissaten',
		setting: 'Order drinks or snacks and chat casually — the barista automatically adapts strictly to your current Fluency Path level.',
		summary: 'Free practice · Always open and automatically scoped to your current Unit grammar & script.',
		requiredAfterUnitOrder: 0,
		blocksUnitOrder: null,
		minTurns: 4,
		missions: ['Greet the barista naturally', 'Order or ask about a drink/food item', 'Respond to a follow-up question'],
		starterPhrases: ['こんにちは。コーヒーを ください。', 'これは いくらですか。', 'ありがとう ございます。'],
		offlineScript: [
			{ partnerJp: 'いらっしゃいませ！ きょうは なにに なさいますか？（コーヒー・おちゃ・パン など）', englishGloss: 'Welcome! What would you like today? (coffee, tea, bread, etc.)', nudge: 'Try: コーヒーを おねがいします / コーヒーを ください。' },
			{ partnerJp: 'かしこまりました！ つめたい ものと あたたかい もの、どちらが いいですか。', englishGloss: 'Certainly! Would you like it cold or hot?', nudge: 'Try: あたたかい コーヒーを おねがいします / つめたいのが いいです。' },
			{ partnerJp: 'はい、すぐ おもち しますね。ここでの ごりようですか、おもちかえり ですか。', englishGloss: 'Right away! Is that for here or to go?', nudge: 'Try: ここで のみます / ここです。' },
			{ partnerJp: 'ありがとう ございます！ どうぞ ごゆっくり！', englishGloss: 'Thank you! Please relax and enjoy!', nudge: '' }
		]
	},
	{
		id: 'free-smalltalk',
		kind: 'free',
		jlpt: 'N5',
		order: 102,
		title: 'Everyday Free Talk',
		jp: 'じゆう かいわ',
		partnerName: 'はるか',
		partnerRole: 'Language exchange partner in Tokyo',
		setting: 'Open back-and-forth Japanese conversation on any topic you want — strictly bounded to your learned grammar and script.',
		summary: 'Free practice · Talk about your day, hobbies, or study goals at your exact current level.',
		requiredAfterUnitOrder: 0,
		blocksUnitOrder: null,
		minTurns: 4,
		missions: ['Keep a natural 4-turn back-and-forth going in Japanese', 'Ask Haruka at least one question'],
		starterPhrases: ['こんにちは！ きょうは いい てんきですね。', 'わたしは まいにち にほんごを べんきょうします。', 'はるかさんは なにが すきですか。'],
		offlineScript: [
			{ partnerJp: 'こんにちは！ きょうは どんな いちにち ですか。', englishGloss: 'Hello! What kind of day are you having today?', nudge: 'Reply in simple Japanese about today!' },
			{ partnerJp: 'そうなんですね！ じかんが ある とき、よく なにを しますか。', englishGloss: 'Really! When you have time, what do you often do?', nudge: 'Try: ほんを よみます / おんがくを ききます / えいがを みます。' },
			{ partnerJp: 'いいですね！ わたしも おんがくや えいがが すきですよ。わたしにも なにか きいて ください！', englishGloss: 'Nice! I like music and movies too. Ask me something too!', nudge: 'Ask Haruka a question ending in か！' },
			{ partnerJp: 'たのしい おはなしを ありがとう！ また いつでも はなしましょうね！', englishGloss: 'Thanks for the fun chat! Let’s talk again anytime!', nudge: '' }
		]
	}
];

export const N5_MANDATORY_CONVERSATIONS = CONVERSATION_SCENARIOS.filter((c) => c.kind === 'mandatory' && c.jlpt === 'N5');
export const N4_MANDATORY_CONVERSATIONS = CONVERSATION_SCENARIOS.filter((c) => c.kind === 'mandatory' && c.jlpt === 'N4');
export const FREE_CONVERSATIONS = CONVERSATION_SCENARIOS.filter((c) => c.kind === 'free');

export const getConversationById = (id: string): ConversationScenario =>
	CONVERSATION_SCENARIOS.find((c) => c.id === id) ?? CONVERSATION_SCENARIOS[0];

export const createDefaultConversationState = (): ConversationState => ({
	completed: {},
	threads: {},
	objectivesByScenario: {},
	autoSpeak: true,
	showGlossDefault: false
});

export function loadConversationState(): ConversationState {
	const raw = readLocalJson<Partial<ConversationState>>(STORAGE_KEY);
	if (!raw) return createDefaultConversationState();
	return {
		...createDefaultConversationState(),
		...raw,
		completed: raw.completed ?? {},
		threads: raw.threads ?? {},
		objectivesByScenario: raw.objectivesByScenario ?? {}
	};
}

export function saveConversationState(state: ConversationState): void {
	writeLocalJson(STORAGE_KEY, state);
	if (typeof localStorage !== 'undefined') notifyStoreChanged('conversations', state);
}

export function isConversationUnlocked(scenario: ConversationScenario, progress: PathProgress): boolean {
	if (scenario.requiredAfterUnitOrder <= 0) return true;
	return FLUENCY_PATH.filter((u) => u.order <= scenario.requiredAfterUnitOrder).every(
		(u) => (progress.unitMastery[u.id] ?? 0) >= 4
	);
}

export function getNextDueMandatoryConversation(
	progress: PathProgress,
	state: ConversationState
): ConversationScenario | null {
	return (
		N5_MANDATORY_CONVERSATIONS.find(
			(c) => isConversationUnlocked(c, progress) && !state.completed[c.id]
		) ?? null
	);
}

export function getBlockingConversationForUnit(
	unitOrder: number,
	progress: PathProgress,
	state: ConversationState
): ConversationScenario | null {
	return (
		N5_MANDATORY_CONVERSATIONS.find(
			(c) =>
				c.blocksUnitOrder !== null &&
				unitOrder >= c.blocksUnitOrder &&
				isConversationUnlocked(c, progress) &&
				!state.completed[c.id]
		) ?? null
	);
}

export interface ParsedConversationMeta {
	englishGloss?: string;
	coachTip?: string;
	objectivesMet?: number[];
	passed?: boolean;
	summary?: string;
}

export function extractConversationMeta(raw: string): { cleanJp: string; meta: ParsedConversationMeta | null } {
	const { cleanText, data } = extractXmlJson<ParsedConversationMeta>(raw, 'conv_state');
	return { cleanJp: cleanText.trim(), meta: data };
}

/**
 * Interactive offline back-and-forth conversation engine so mandatory conversations
 * work seamlessly even with zero internet / zero Vercel.
 */
export function runOfflineConversationTurn(
	scenario: ConversationScenario,
	messages: { role: 'user' | 'assistant'; content: string }[]
): string {
	const script = scenario.offlineScript;
	const userTurns = messages.filter((m) => m.role === 'user');
	const stepIdx = Math.min(userTurns.length, script.length - 1);
	const current = script[stepIdx];

	let coachTip = '';
	if (userTurns.length > 0) {
		const prevScript = script[Math.min(userTurns.length - 1, script.length - 1)];
		const lastUser = userTurns[userTurns.length - 1].content.trim();
		if (prevScript?.expect && !prevScript.expect.test(lastUser) && prevScript.checkHint) {
			coachTip = prevScript.checkHint;
		}
	}

	const metCount = Math.min(scenario.missions.length, userTurns.length);
	const objectivesMet = Array.from({ length: metCount }, (_, i) => i);
	const passed = userTurns.length >= Math.min(scenario.minTurns, script.length - 1);

	const meta: ParsedConversationMeta = {
		englishGloss: current.englishGloss,
		...(coachTip ? { coachTip } : {}),
		objectivesMet,
		...(passed
			? { passed: true, summary: `Completed ${userTurns.length} back-and-forth Japanese turns in "${scenario.title}" (Offline Mode).` }
			: {})
	};

	return `${current.partnerJp}\n<conv_state>${JSON.stringify(meta)}</conv_state>`;
}
