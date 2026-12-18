// Language names and short facts. Figures are rounded and approximate (mostly from Wikipedia).
// Speakers = all speakers, first and second language, unless noted.

const names = new Intl.DisplayNames(['en'], { type: 'language' });
const ISO = { jw: 'jv' }; // Whisper/VoxLingua code -> ISO 639-1
const ALIAS = { nn: 'no' }; // Norwegian Nynorsk shares the Norwegian facts

export function languageName(code) {
  try {
    return names.of(ISO[code] ?? code) ?? code;
  } catch {
    return code;
  }
}

export function isoCode(code) {
  return ISO[code] ?? code;
}

export function factsFor(code) {
  return FACTS[code] ?? FACTS[ALIAS[code]] ?? null;
}

// Writing system each language's words should come out in. Whisper sometimes "hears" a language it barely
// knows in the wrong script (e.g. Georgian as Latin gibberish); such words are hidden instead of shown.
const SCRIPT = {
  Georgian: 'ka', Armenian: 'hy', Greek: 'el', Hebrew: 'he yi', Thai: 'th', Lao: 'lo', Khmer: 'km', Myanmar: 'my',
  Hangul: 'ko', Ethiopic: 'am', Tibetan: 'bo', Sinhala: 'si', Gujarati: 'gu', Gurmukhi: 'pa', Bengali: 'bn as',
  Tamil: 'ta', Telugu: 'te', Kannada: 'kn', Malayalam: 'ml', Devanagari: 'hi mr ne sa',
  Arabic: 'ar fa ur ps sd ug', Cyrillic: 'ru uk be bg mk kk ky tg tt ba mn sr',
  Han: 'zh', 'Han|Hiragana|Katakana': 'ja',
};
const scriptOf = {};
for (const [script, codes] of Object.entries(SCRIPT)) for (const c of codes.split(' ')) scriptOf[c] = script;

export function wordsLookRight(code, text) {
  const script = scriptOf[code] ?? 'Latin';
  const re = new RegExp(`(${script.split('|').map((s) => `\\p{Script=${s}}`).join('|')})`, 'u');
  if (code === 'sr' && /\p{Script=Latin}/u.test(text)) return true; // Serbian is written in both scripts
  return re.test(text);
}

// family, related, speakers, where, script, hello [text, transliteration], thanks [text, transliteration]
const f = (family, related, speakers, where, script, hello, thanks) => ({ family, related, speakers, where, script, hello, thanks });

const FACTS = {
  en: f('Indo-European › Germanic', 'Scots, Frisian, Dutch, German', '~1.5 billion (~390 million native)', 'UK, US, Canada, Australia, Ireland, New Zealand, India, Nigeria and many more', 'Latin', ['Hello'], ['Thank you']),
  zh: f('Sino-Tibetan › Sinitic', 'Cantonese, Wu (Shanghainese), Min, Hakka', '~1.2 billion (Mandarin)', 'China, Taiwan, Singapore', 'Chinese characters', ['你好', 'nǐ hǎo'], ['谢谢', 'xièxie']),
  hi: f('Indo-European › Indo-Aryan', 'Urdu (nearly the same spoken language), Punjabi, Bengali', '~610 million', 'India', 'Devanagari', ['नमस्ते', 'namaste'], ['धन्यवाद', 'dhanyavaad']),
  es: f('Indo-European › Romance', 'Portuguese, Galician, Catalan, Italian', '~560 million', 'Spain, Mexico, Colombia, Argentina, the US and most of Latin America', 'Latin', ['Hola'], ['Gracias']),
  ar: f('Afro-Asiatic › Semitic', 'Hebrew, Maltese, Aramaic, Amharic', '~400 million', 'Egypt, Saudi Arabia, Algeria, Iraq, Morocco and 17 more countries', 'Arabic', ['مرحبا', 'marhaban'], ['شكرا', 'shukran']),
  fr: f('Indo-European › Romance', 'Occitan, Catalan, Italian, Spanish', '~310 million', 'France, Canada, Belgium, Switzerland, much of West and Central Africa', 'Latin', ['Bonjour'], ['Merci']),
  bn: f('Indo-European › Indo-Aryan', 'Assamese, Odia, Hindi', '~270 million', 'Bangladesh, India (West Bengal)', 'Bengali', ['নমস্কার', 'nomoshkar'], ['ধন্যবাদ', 'dhonnobad']),
  pt: f('Indo-European › Romance', 'Galician, Spanish', '~265 million', 'Brazil, Portugal, Angola, Mozambique', 'Latin', ['Olá'], ['Obrigado / Obrigada']),
  ru: f('Indo-European › Slavic (East)', 'Ukrainian, Belarusian, Rusyn', '~255 million (~150 million native)', 'Russia, Belarus, Kazakhstan, Kyrgyzstan; widely understood across the former USSR', 'Cyrillic', ['Привет', 'privet'], ['Спасибо', 'spasibo']),
  ur: f('Indo-European › Indo-Aryan', 'Hindi (nearly the same spoken language), Punjabi', '~230 million', 'Pakistan, India', 'Perso-Arabic (Nastaliq)', ['السلام علیکم', 'assalam-o-alaikum'], ['شکریہ', 'shukriya']),
  id: f('Austronesian › Malayic', 'Malay (mutually intelligible), Javanese, Sundanese', '~250 million (mostly second language)', 'Indonesia', 'Latin', ['Halo'], ['Terima kasih']),
  de: f('Indo-European › Germanic', 'Luxembourgish, Dutch, Yiddish, English', '~135 million', 'Germany, Austria, Switzerland, Liechtenstein, Luxembourg', 'Latin', ['Hallo'], ['Danke']),
  ja: f('Japonic', 'Ryukyuan languages (Okinawan and others)', '~125 million', 'Japan', 'Kanji, hiragana, katakana', ['こんにちは', 'konnichiwa'], ['ありがとう', 'arigatō']),
  pa: f('Indo-European › Indo-Aryan', 'Hindi, Urdu, Saraiki', '~150 million', 'Pakistan (Punjab), India (Punjab)', 'Gurmukhi in India, Shahmukhi in Pakistan', ['ਸਤ ਸ੍ਰੀ ਅਕਾਲ', 'sat sri akal'], ['ਧੰਨਵਾਦ', 'dhannvaad']),
  mr: f('Indo-European › Indo-Aryan', 'Konkani, Hindi', '~99 million', 'India (Maharashtra)', 'Devanagari', ['नमस्कार', 'namaskar'], ['धन्यवाद', 'dhanyavaad']),
  te: f('Dravidian', 'Tamil, Kannada, Malayalam', '~96 million', 'India (Andhra Pradesh, Telangana)', 'Telugu', ['నమస్కారం', 'namaskaram'], ['ధన్యవాదాలు', 'dhanyavaadaalu']),
  tr: f('Turkic (Oghuz)', 'Azerbaijani, Turkmen, Gagauz', '~90 million', 'Turkey, Cyprus', 'Latin', ['Merhaba'], ['Teşekkürler']),
  ta: f('Dravidian', 'Malayalam, Kannada, Telugu', '~87 million', 'India (Tamil Nadu), Sri Lanka, Singapore', 'Tamil', ['வணக்கம்', 'vanakkam'], ['நன்றி', 'nandri']),
  vi: f('Austroasiatic › Vietic', 'Muong; distantly Khmer', '~86 million', 'Vietnam', 'Latin with many diacritics', ['Xin chào'], ['Cảm ơn']),
  ko: f('Koreanic', 'Jeju', '~82 million', 'South Korea, North Korea', 'Hangul', ['안녕하세요', 'annyeonghaseyo'], ['감사합니다', 'gamsahamnida']),
  sw: f('Niger-Congo › Bantu', 'Comorian, Zulu, Lingala', '~80 million (mostly second language)', 'Tanzania, Kenya, Uganda, DR Congo', 'Latin', ['Jambo / Habari'], ['Asante']),
  ms: f('Austronesian › Malayic', 'Indonesian (mutually intelligible), Minangkabau', '~80 million', 'Malaysia, Brunei, Singapore', 'Latin (also Jawi)', ['Helo'], ['Terima kasih']),
  tl: f('Austronesian › Philippine', 'Cebuano, Ilocano, Hiligaynon', '~80 million (as Filipino)', 'Philippines', 'Latin', ['Kumusta'], ['Salamat']),
  fa: f('Indo-European › Iranian', 'Dari and Tajik (varieties of Persian), Kurdish, Pashto', '~110 million', 'Iran, Afghanistan (Dari), Tajikistan (Tajik)', 'Perso-Arabic (Cyrillic for Tajik)', ['سلام', 'salâm'], ['ممنون', 'mamnun']),
  it: f('Indo-European › Romance', 'Corsican, Sardinian, Spanish, Romanian', '~68 million', 'Italy, Switzerland, San Marino', 'Latin', ['Ciao'], ['Grazie']),
  th: f('Kra-Dai › Tai', 'Lao, Shan, Zhuang', '~60 million', 'Thailand', 'Thai', ['สวัสดี', 'sawatdee'], ['ขอบคุณ', 'khop khun']),
  pl: f('Indo-European › Slavic (West)', 'Czech, Slovak, Kashubian, Sorbian', '~40 million', 'Poland', 'Latin', ['Cześć'], ['Dziękuję']),
  uk: f('Indo-European › Slavic (East)', 'Belarusian, Rusyn, Russian, Polish', '~35 million', 'Ukraine', 'Cyrillic', ['Привіт', 'pryvit'], ['Дякую', 'diakuiu']),
  uz: f('Turkic (Karluk)', 'Uyghur, Kazakh, Turkish', '~35 million', 'Uzbekistan, Afghanistan, Tajikistan', 'Latin (also Cyrillic)', ['Salom'], ['Rahmat']),
  nl: f('Indo-European › Germanic', 'Afrikaans, German, Frisian, English', '~25 million', 'Netherlands, Belgium, Suriname', 'Latin', ['Hallo'], ['Dank je']),
  ro: f('Indo-European › Romance', 'Aromanian, Italian', '~25 million', 'Romania, Moldova', 'Latin', ['Bună'], ['Mulțumesc']),
  az: f('Turkic (Oghuz)', 'Turkish, Turkmen', '~25 million', 'Azerbaijan, north-west Iran, Georgia, Russia', 'Latin in Azerbaijan, Perso-Arabic in Iran', ['Salam'], ['Təşəkkür edirəm']),
  el: f('Indo-European › Hellenic', 'Pontic Greek, Tsakonian (no close relatives outside Greek)', '~13 million', 'Greece, Cyprus', 'Greek', ['Γεια σου', 'yia sou'], ['Ευχαριστώ', 'efcharistó']),
  hu: f('Uralic › Ugric', 'Khanty, Mansi; distantly Finnish and Estonian', '~13 million', 'Hungary, Romania, Slovakia, Serbia', 'Latin', ['Szia'], ['Köszönöm']),
  kk: f('Turkic (Kipchak)', 'Kyrgyz, Tatar, Karakalpak', '~13 million', 'Kazakhstan, China (Xinjiang)', 'Cyrillic (moving to Latin)', ['Сәлем', 'sälem'], ['Рақмет', 'raqmet']),
  sv: f('Indo-European › Germanic (North)', 'Norwegian, Danish, Icelandic', '~13 million', 'Sweden, Finland', 'Latin', ['Hej'], ['Tack']),
  sr: f('Indo-European › Slavic (South)', 'Croatian, Bosnian, Montenegrin (one language, several standards), Slovenian', '~12 million', 'Serbia, Bosnia and Herzegovina, Montenegro', 'Cyrillic and Latin', ['Здраво', 'zdravo'], ['Хвала', 'hvala']),
  cs: f('Indo-European › Slavic (West)', 'Slovak, Polish', '~11 million', 'Czechia', 'Latin', ['Ahoj'], ['Děkuji']),
  he: f('Afro-Asiatic › Semitic', 'Arabic, Aramaic, Maltese', '~9 million', 'Israel', 'Hebrew', ['שלום', 'shalom'], ['תודה', 'toda']),
  bg: f('Indo-European › Slavic (South)', 'Macedonian, Serbian', '~8 million', 'Bulgaria', 'Cyrillic', ['Здравей', 'zdravey'], ['Благодаря', 'blagodarya']),
  fi: f('Uralic › Finnic', 'Estonian, Karelian; distantly Hungarian', '~5.5 million', 'Finland, Sweden', 'Latin', ['Hei'], ['Kiitos']),
  da: f('Indo-European › Germanic (North)', 'Norwegian, Swedish', '~6 million', 'Denmark, Greenland, Faroe Islands', 'Latin', ['Hej'], ['Tak']),
  no: f('Indo-European › Germanic (North)', 'Swedish, Danish, Icelandic', '~5 million', 'Norway', 'Latin', ['Hei'], ['Takk']),
  sk: f('Indo-European › Slavic (West)', 'Czech, Polish', '~5 million', 'Slovakia', 'Latin', ['Ahoj'], ['Ďakujem']),
  hr: f('Indo-European › Slavic (South)', 'Serbian, Bosnian, Montenegrin, Slovenian', '~5 million', 'Croatia, Bosnia and Herzegovina', 'Latin', ['Bok'], ['Hvala']),
  be: f('Indo-European › Slavic (East)', 'Ukrainian, Russian, Polish', '~5 million', 'Belarus', 'Cyrillic', ['Прывітанне', 'pryvitannie'], ['Дзякуй', 'dziakuj']),
  hy: f('Indo-European › Armenian (a branch of its own)', 'none close; its own branch of Indo-European', '~6 million', 'Armenia; large diaspora in Russia, the US, France, Georgia', 'Armenian alphabet', ['Բարեւ', 'barev'], ['Շնորհակալություն', 'shnorhakalutyun']),
  ka: f('Kartvelian', 'Mingrelian (Megrelian), Laz, Svan', '~4 million', 'Georgia', 'Georgian (Mkhedruli), its own alphabet', ['გამარჯობა', 'gamarjoba'], ['მადლობა', 'madloba']),
};
