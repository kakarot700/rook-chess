/**
 * One translation layer for the whole UI.
 *
 * English is the source. Every other language is a partial map: a key that is
 * missing falls back to English and is counted, so the Settings page can say
 * "partly translated" instead of showing a blank label.
 */

export const LANGUAGES = [
  { code: 'en', name: 'English', english: 'English', dir: 'ltr' },
  { code: 'hi', name: 'हिन्दी', english: 'Hindi', dir: 'ltr' },
  { code: 'es', name: 'Español', english: 'Spanish', dir: 'ltr' },
  { code: 'pt', name: 'Português', english: 'Portuguese', dir: 'ltr' },
  { code: 'fr', name: 'Français', english: 'French', dir: 'ltr' },
  { code: 'ar', name: 'العربية', english: 'Arabic', dir: 'rtl' },
  { code: 'he', name: 'עברית', english: 'Hebrew', dir: 'rtl' },
] as const

export type LanguageCode = (typeof LANGUAGES)[number]['code']
export type LanguageChoice = LanguageCode | 'auto'

export const DEFAULT_LANGUAGE: LanguageCode = 'en'
export const LANGUAGE_CHOICES: LanguageChoice[] = [
  'auto',
  'en',
  'hi',
  'es',
  'pt',
  'fr',
  'ar',
  'he',
]

export function isLanguageCode(value: unknown): value is LanguageCode {
  return (
    typeof value === 'string' &&
    LANGUAGES.some((language) => language.code === value)
  )
}

export function isLanguageChoice(value: unknown): value is LanguageChoice {
  return value === 'auto' || isLanguageCode(value)
}

/** Pick the language to use: the saved choice, or the first browser tag we know. */
export function resolveLanguage(
  choice: LanguageChoice | null | undefined,
  browserTags: readonly string[] = [],
): LanguageCode {
  if (isLanguageCode(choice)) return choice
  for (const tag of browserTags) {
    const code = String(tag).split('-')[0].toLowerCase()
    if (isLanguageCode(code)) return code
  }
  return DEFAULT_LANGUAGE
}

export function isRtl(code: LanguageCode) {
  const entry = LANGUAGES.find((language) => language.code === code)
  return (entry?.dir as string | undefined) === 'rtl'
}

const en = {
  'nav.play': 'Play',
  'nav.games': 'Your games',
  'nav.watch': 'Watch',
  'nav.bots': 'Bots',
  'nav.analysis': 'Analysis',
  'nav.puzzles': 'Puzzles',
  'nav.rush': 'Puzzle Rush',
  'nav.lessons': 'Lessons',
  'nav.tournaments': 'Tournaments',
  'nav.challenges': 'Challenges',
  'nav.friends': 'Friends',
  'nav.messages': 'Messages',
  'nav.forums': 'Forums',
  'nav.clubs': 'Clubs',
  'nav.profile': 'Profile',
  'nav.settings': 'Settings',
  'nav.upgrade': 'Upgrade',
  'nav.moderation': 'Moderation',
  'nav.leaderboard': 'Leaderboard',
  'nav.howToPlay': 'How to play',
  'nav.more': 'More',
  'nav.community': 'Community',
  'nav.close': 'Close',
  'nav.menu': 'All pages',

  'tab.play': 'Play',
  'tab.puzzles': 'Puzzles',
  'tab.learn': 'Learn',
  'tab.community': 'Community',
  'tab.more': 'More',

  'panel.play': 'Play chess',
  'panel.games': 'Your games',
  'panel.watch': 'Watch',
  'panel.bots': 'Bots',
  'panel.analysis': 'Analysis',
  'panel.puzzles': 'Puzzles',
  'panel.rush': 'Puzzle Rush',
  'panel.lessons': 'Lessons',
  'panel.tournaments': 'Tournaments',
  'panel.challenges': 'Challenges',
  'panel.friends': 'Friends',
  'panel.messages': 'Messages',
  'panel.forums': 'Forums',
  'panel.clubs': 'Clubs & teams',
  'panel.profile': 'Profile',
  'panel.settings': 'Settings',
  'panel.upgrade': 'Upgrade',
  'panel.moderation': 'Moderation',

  'sub.play': 'Casual chess',
  'sub.games': 'Results and moves',
  'sub.watch': 'Live games and replays',
  'sub.bots': 'The bot ladder',
  'sub.analysis': 'Board and engine',
  'sub.puzzles': 'One move at a time',
  'sub.rush': 'Beat the clock',
  'sub.lessons': 'Short guided drills',
  'sub.tournaments': 'Arena and Swiss',
  'sub.challenges': 'Invite a player',
  'sub.friends': 'Your circle',
  'sub.messages': 'Private talks',
  'sub.forums': 'Community talk',
  'sub.clubs': 'Teams and club life',
  'sub.profile': 'Your record',
  'sub.settings': 'Board and play',
  'sub.upgrade': 'Plans and receipts',
  'sub.moderation': 'Fair play and reports',

  'play.newGame': 'New game',
  'play.gameType': 'Game type',
  'play.live': 'Live',
  'play.daily': 'Daily',
  'play.timeControl': 'Time control',
  'play.minutes': 'Minutes',
  'play.increment': 'Increment',
  'play.variant': 'Variant',
  'play.rated': 'Rated game',
  'play.casual': 'Casual',
  'play.quickMatch': 'Quick match',
  'play.playOnline': 'Play online',
  'play.invite': 'Invite a friend',
  'play.openGames': 'Open games',
  'play.noOpenGames': 'No open games yet',
  'play.playBot': 'Play a bot',
  'play.gameCode': 'Have a game code?',
  'play.opponent': 'Your opponent',

  'board.flip': 'Flip board',
  'board.moves': 'Moves',
  'board.resign': 'Resign',
  'board.draw': 'Offer draw',
  'board.hint': 'Hint',
  'board.arrows': 'Arrows',
  'board.promote': 'Promote pawn',
  'board.cancel': 'Cancel',
  'board.sound': 'Sound',
  'board.captured': 'Captured',
  'board.toMove': 'White to move',
  'board.movesTitle': 'Moves',
  'board.closeSheet': 'Close moves',

  'settings.language': 'Language',
  'settings.languageHint': 'Menus, dates and numbers',
  'settings.auto': 'Auto (browser language)',
  'settings.partly': 'Partly translated',
  'settings.guestStored': 'Saved in this browser',
  'settings.accountStored': 'Saved to your account',
  'settings.board': 'Board',

  'upgrade.plans': 'Plans',
  'upgrade.free': 'Free',
  'upgrade.month': 'per month',
  'upgrade.year': 'per year',
  'upgrade.choose': 'Choose plan',
  'upgrade.current': 'Current plan',
  'upgrade.reason': 'Why upgrade',
}

export type TranslationKey = keyof typeof en | string

export const EN: Record<string, string> = { ...en }
export const EN_BASE_KEYS = Object.keys(en) as TranslationKey[]
export let EN_KEYS = Object.keys(EN) as TranslationKey[]
/** Recompute EN_KEYS after extra English tables register (tests call this). */
export function refreshEnKeys() { EN_KEYS = Object.keys(EN) as TranslationKey[]; return EN_KEYS }

const hiBase: Partial<Record<string, string>> = {
  'nav.play': 'खेलें',
  'nav.games': 'आपके खेल',
  'nav.watch': 'देखें',
  'nav.bots': 'बॉट',
  'nav.analysis': 'विश्लेषण',
  'nav.puzzles': 'पहेलियाँ',
  'nav.rush': 'पहेली रश',
  'nav.lessons': 'पाठ',
  'nav.tournaments': 'टूर्नामेंट',
  'nav.challenges': 'चुनौतियाँ',
  'nav.friends': 'मित्र',
  'nav.messages': 'संदेश',
  'nav.forums': 'फ़ोरम',
  'nav.clubs': 'क्लब',
  'nav.profile': 'प्रोफ़ाइल',
  'nav.settings': 'सेटिंग्स',
  'nav.upgrade': 'अपग्रेड',
  'nav.moderation': 'निगरानी',
  'nav.leaderboard': 'लीडरबोर्ड',
  'nav.howToPlay': 'खेलना कैसे सीखें',
  'nav.more': 'और',
  'nav.community': 'समुदाय',
  'nav.close': 'बंद करें',
  'nav.menu': 'सभी पेज',
  'tab.play': 'खेलें',
  'tab.puzzles': 'पहेलियाँ',
  'tab.learn': 'सीखें',
  'tab.community': 'समुदाय',
  'tab.more': 'और',
  'panel.play': 'शतरंज खेलें',
  'panel.games': 'आपके खेल',
  'panel.watch': 'देखें',
  'panel.bots': 'बॉट',
  'panel.analysis': 'विश्लेषण',
  'panel.puzzles': 'पहेलियाँ',
  'panel.rush': 'पहेली रश',
  'panel.lessons': 'पाठ',
  'panel.tournaments': 'टूर्नामेंट',
  'panel.challenges': 'चुनौतियाँ',
  'panel.friends': 'मित्र',
  'panel.messages': 'संदेश',
  'panel.forums': 'फ़ोरम',
  'panel.clubs': 'क्लब और टीमें',
  'panel.profile': 'प्रोफ़ाइल',
  'panel.settings': 'सेटिंग्स',
  'panel.upgrade': 'अपग्रेड',
  'panel.moderation': 'निगरानी',
  'sub.play': 'साधारण शतरंज',
  'sub.games': 'नतीजे और चालें',
  'sub.watch': 'जीवंत खेल और रिप्ले',
  'sub.bots': 'बॉट की सीढ़ी',
  'sub.analysis': 'बोर्ड और इंजन',
  'sub.puzzles': 'एक बार में एक चाल',
  'sub.rush': 'समय से जीतें',
  'sub.lessons': 'छोटे अभ्यास',
  'sub.tournaments': 'एरीना और स्विस',
  'sub.challenges': 'खिलाड़ी को बुलाएँ',
  'sub.friends': 'आपका दायरा',
  'sub.messages': 'निजी बातचीत',
  'sub.forums': 'समुदाय की बातें',
  'sub.clubs': 'टीम और क्लब',
  'sub.profile': 'आपका रिकॉर्ड',
  'sub.settings': 'बोर्ड और खेल',
  'sub.upgrade': 'प्लान और रसीदें',
  'sub.moderation': 'निष्पक्ष खेल और शिकायतें',
  'play.newGame': 'नया खेल',
  'play.gameType': 'खेल का प्रकार',
  'play.live': 'तुरंत',
  'play.daily': 'प्रतिदिन',
  'play.timeControl': 'समय नियंत्रण',
  'play.minutes': 'मिनट',
  'play.increment': 'बढ़ोतरी',
  'play.variant': 'प्रकार',
  'play.rated': 'रेटिंग वाला खेल',
  'play.casual': 'साधारण',
  'play.quickMatch': 'तुरंत मैच',
  'play.playOnline': 'ऑनलाइन खेलें',
  'play.invite': 'मित्र को बुलाएँ',
  'play.openGames': 'खुले खेल',
  'play.noOpenGames': 'अभी कोई खुला खेल नहीं',
  'play.playBot': 'बॉट से खेलें',
  'play.gameCode': 'गेम कोड है?',
  'play.opponent': 'आपका प्रतिद्वंद्वी',
  'board.flip': 'बोर्ड पलटें',
  'board.moves': 'चालें',
  'board.resign': 'हार मानें',
  'board.draw': 'बराबरी का प्रस्ताव',
  'board.hint': 'संकेत',
  'board.arrows': 'तीर',
  'board.promote': 'प्यादा बदलें',
  'board.cancel': 'रद्द करें',
  'board.sound': 'आवाज़',
  'board.captured': 'पकड़े गए मोहरे',
  'board.toMove': 'सफ़ेद की चाल',
  'board.movesTitle': 'चालें',
  'board.closeSheet': 'चालें बंद करें',
  'settings.language': 'भाषा',
  'settings.languageHint': 'मेन्यू, तारीख़ और संख्या',
  'settings.auto': 'स्वतः (ब्राउज़र की भाषा)',
  'settings.partly': 'आंशिक अनुवाद',
  'settings.guestStored': 'इस ब्राउज़र में सहेजा',
  'settings.accountStored': 'आपके खाते में सहेजा',
  'settings.board': 'बोर्ड',
  'upgrade.plans': 'प्लान',
  'upgrade.free': 'मुफ़्त',
  'upgrade.month': 'प्रति माह',
  'upgrade.year': 'प्रति वर्ष',
  'upgrade.choose': 'प्लान चुनें',
  'upgrade.current': 'मौजूदा प्लान',
  'upgrade.reason': 'अपग्रेड क्यों',
}

const hi: Partial<Record<string, string>> = { ...hiBase }

const esBase: Partial<Record<string, string>> = {
  'nav.play': 'Jugar',
  'nav.games': 'Tus partidas',
  'nav.watch': 'Ver',
  'nav.bots': 'Bots',
  'nav.analysis': 'Análisis',
  'nav.puzzles': 'Problemas',
  'nav.rush': 'Rush de problemas',
  'nav.lessons': 'Lecciones',
  'nav.tournaments': 'Torneos',
  'nav.challenges': 'Desafíos',
  'nav.friends': 'Amigos',
  'nav.messages': 'Mensajes',
  'nav.forums': 'Foros',
  'nav.clubs': 'Clubes',
  'nav.profile': 'Perfil',
  'nav.settings': 'Ajustes',
  'nav.upgrade': 'Mejorar plan',
  'nav.moderation': 'Moderación',
  'nav.leaderboard': 'Clasificación',
  'nav.howToPlay': 'Cómo jugar',
  'nav.more': 'Más',
  'nav.community': 'Comunidad',
  'nav.close': 'Cerrar',
  'nav.menu': 'Todas las páginas',
  'tab.play': 'Jugar',
  'tab.puzzles': 'Problemas',
  'tab.learn': 'Aprender',
  'tab.community': 'Comunidad',
  'tab.more': 'Más',
  'panel.play': 'Juega al ajedrez',
  'panel.games': 'Tus partidas',
  'panel.watch': 'Ver',
  'panel.bots': 'Bots',
  'panel.analysis': 'Análisis',
  'panel.puzzles': 'Problemas',
  'panel.rush': 'Rush de problemas',
  'panel.lessons': 'Lecciones',
  'panel.tournaments': 'Torneos',
  'panel.challenges': 'Desafíos',
  'panel.friends': 'Amigos',
  'panel.messages': 'Mensajes',
  'panel.forums': 'Foros',
  'panel.clubs': 'Clubes y equipos',
  'panel.profile': 'Perfil',
  'panel.settings': 'Ajustes',
  'panel.upgrade': 'Mejorar plan',
  'panel.moderation': 'Moderación',
  'sub.play': 'Ajedrez casual',
  'sub.games': 'Resultados y jugadas',
  'sub.watch': 'Partidas en vivo y repeticiones',
  'sub.bots': 'La escala de bots',
  'sub.analysis': 'Tablero y motor',
  'sub.puzzles': 'Una jugada a la vez',
  'sub.rush': 'Contra el reloj',
  'sub.lessons': 'Ejercicios cortos',
  'sub.tournaments': 'Arena y suizo',
  'sub.challenges': 'Invita a un jugador',
  'sub.friends': 'Tu círculo',
  'sub.messages': 'Charlas privadas',
  'sub.forums': 'Charla de la comunidad',
  'sub.clubs': 'Equipos y clubes',
  'sub.profile': 'Tu historial',
  'sub.settings': 'Tablero y juego',
  'sub.upgrade': 'Planes y recibos',
  'sub.moderation': 'Juego limpio y reportes',
  'play.newGame': 'Nueva partida',
  'play.gameType': 'Tipo de partida',
  'play.live': 'En vivo',
  'play.daily': 'Diaria',
  'play.timeControl': 'Control de tiempo',
  'play.minutes': 'Minutos',
  'play.increment': 'Incremento',
  'play.variant': 'Variante',
  'play.rated': 'Partida con puntaje',
  'play.casual': 'Casual',
  'play.quickMatch': 'Partida rápida',
  'play.playOnline': 'Jugar en línea',
  'play.invite': 'Invitar a un amigo',
  'play.openGames': 'Partidas abiertas',
  'play.noOpenGames': 'Aún no hay partidas abiertas',
  'play.playBot': 'Jugar contra un bot',
  'play.gameCode': '¿Tienes un código?',
  'play.opponent': 'Tu rival',
  'board.flip': 'Girar tablero',
  'board.moves': 'Jugadas',
  'board.resign': 'Abandonar',
  'board.draw': 'Ofrecer tablas',
  'board.hint': 'Pista',
  'board.arrows': 'Flechas',
  'board.promote': 'Elegir pieza',
  'board.cancel': 'Cancelar',
  'board.sound': 'Sonido',
  'board.captured': 'Capturadas',
  'board.toMove': 'Juegan blancas',
  'board.movesTitle': 'Jugadas',
  'board.closeSheet': 'Cerrar jugadas',
  'settings.language': 'Idioma',
  'settings.languageHint': 'Menús, fechas y números',
  'settings.auto': 'Automático (idioma del navegador)',
  'settings.partly': 'Traducción parcial',
  'settings.guestStored': 'Guardado en este navegador',
  'settings.accountStored': 'Guardado en tu cuenta',
  'settings.board': 'Tablero',
  'upgrade.plans': 'Planes',
  'upgrade.free': 'Gratis',
  'upgrade.month': 'por mes',
  'upgrade.year': 'por año',
  'upgrade.choose': 'Elegir plan',
  'upgrade.current': 'Plan actual',
  'upgrade.reason': 'Por qué mejorar',
}

const es: Partial<Record<string, string>> = { ...esBase }

const ptBase: Partial<Record<string, string>> = {
  'nav.play': 'Jogar',
  'nav.games': 'Suas partidas',
  'nav.watch': 'Assistir',
  'nav.bots': 'Bots',
  'nav.analysis': 'Análise',
  'nav.puzzles': 'Puzzles',
  'nav.rush': 'Rush de puzzles',
  'nav.lessons': 'Lições',
  'nav.tournaments': 'Torneios',
  'nav.challenges': 'Desafios',
  'nav.friends': 'Amigos',
  'nav.messages': 'Mensagens',
  'nav.forums': 'Fóruns',
  'nav.clubs': 'Clubes',
  'nav.profile': 'Perfil',
  'nav.settings': 'Configurações',
  'nav.upgrade': 'Melhorar plano',
  'nav.moderation': 'Moderação',
  'nav.leaderboard': 'Classificação',
  'nav.howToPlay': 'Como jogar',
  'nav.more': 'Mais',
  'nav.community': 'Comunidade',
  'nav.close': 'Fechar',
  'nav.menu': 'Todas as páginas',
  'tab.play': 'Jogar',
  'tab.puzzles': 'Puzzles',
  'tab.learn': 'Aprender',
  'tab.community': 'Comunidade',
  'tab.more': 'Mais',
  'panel.play': 'Jogue xadrez',
  'panel.games': 'Suas partidas',
  'panel.watch': 'Assistir',
  'panel.bots': 'Bots',
  'panel.analysis': 'Análise',
  'panel.puzzles': 'Puzzles',
  'panel.rush': 'Rush de puzzles',
  'panel.lessons': 'Lições',
  'panel.tournaments': 'Torneios',
  'panel.challenges': 'Desafios',
  'panel.friends': 'Amigos',
  'panel.messages': 'Mensagens',
  'panel.forums': 'Fóruns',
  'panel.clubs': 'Clubes e equipes',
  'panel.profile': 'Perfil',
  'panel.settings': 'Configurações',
  'panel.upgrade': 'Melhorar plano',
  'panel.moderation': 'Moderação',
  'sub.play': 'Xadrez casual',
  'sub.games': 'Resultados e lances',
  'sub.watch': 'Partidas ao vivo e replays',
  'sub.bots': 'A escada dos bots',
  'sub.analysis': 'Tabuleiro e motor',
  'sub.puzzles': 'Um lance por vez',
  'sub.rush': 'Corra contra o relógio',
  'sub.lessons': 'Exercícios curtos',
  'sub.tournaments': 'Arena e suíço',
  'sub.challenges': 'Convide um jogador',
  'sub.friends': 'Seu círculo',
  'sub.messages': 'Conversas privadas',
  'sub.forums': 'Conversa da comunidade',
  'sub.clubs': 'Equipes e clubes',
  'sub.profile': 'Seu histórico',
  'sub.settings': 'Tabuleiro e jogo',
  'sub.upgrade': 'Planos e recibos',
  'sub.moderation': 'Jogo limpo e denúncias',
  'play.newGame': 'Nova partida',
  'play.gameType': 'Tipo de partida',
  'play.live': 'Ao vivo',
  'play.daily': 'Diária',
  'play.timeControl': 'Controle de tempo',
  'play.minutes': 'Minutos',
  'play.increment': 'Incremento',
  'play.variant': 'Variante',
  'play.rated': 'Partida valendo rating',
  'play.casual': 'Casual',
  'play.quickMatch': 'Partida rápida',
  'play.playOnline': 'Jogar online',
  'play.invite': 'Convidar um amigo',
  'play.openGames': 'Partidas abertas',
  'play.noOpenGames': 'Nenhuma partida aberta',
  'play.playBot': 'Jogar contra um bot',
  'play.gameCode': 'Tem um código?',
  'play.opponent': 'Seu adversário',
  'board.flip': 'Girar tabuleiro',
  'board.moves': 'Lances',
  'board.resign': 'Desistir',
  'board.draw': 'Propor empate',
  'board.hint': 'Dica',
  'board.arrows': 'Setas',
  'board.promote': 'Escolher peça',
  'board.cancel': 'Cancelar',
  'board.sound': 'Som',
  'board.captured': 'Capturadas',
  'board.toMove': 'Brancas jogam',
  'board.movesTitle': 'Lances',
  'board.closeSheet': 'Fechar lances',
  'settings.language': 'Idioma',
  'settings.languageHint': 'Menus, datas e números',
  'settings.auto': 'Automático (idioma do navegador)',
  'settings.partly': 'Tradução parcial',
  'settings.guestStored': 'Salvo neste navegador',
  'settings.accountStored': 'Salvo na sua conta',
  'settings.board': 'Tabuleiro',
  'upgrade.plans': 'Planos',
  'upgrade.free': 'Grátis',
  'upgrade.month': 'por mês',
  'upgrade.year': 'por ano',
  'upgrade.choose': 'Escolher plano',
  'upgrade.current': 'Plano atual',
  'upgrade.reason': 'Por que melhorar',
}

const pt: Partial<Record<string, string>> = { ...ptBase }

const frBase: Partial<Record<string, string>> = {
  'nav.play': 'Jouer',
  'nav.games': 'Vos parties',
  'nav.watch': 'Regarder',
  'nav.bots': 'Robots',
  'nav.analysis': 'Analyse',
  'nav.puzzles': 'Problèmes',
  'nav.rush': 'Rush de problèmes',
  'nav.lessons': 'Leçons',
  'nav.tournaments': 'Tournois',
  'nav.challenges': 'Défis',
  'nav.friends': 'Amis',
  'nav.messages': 'Messages',
  'nav.forums': 'Forums',
  'nav.clubs': 'Clubs',
  'nav.profile': 'Profil',
  'nav.settings': 'Réglages',
  'nav.upgrade': 'Améliorer',
  'nav.moderation': 'Modération',
  'nav.leaderboard': 'Classement',
  'nav.howToPlay': 'Comment jouer',
  'nav.more': 'Plus',
  'nav.community': 'Communauté',
  'nav.close': 'Fermer',
  'nav.menu': 'Toutes les pages',
  'tab.play': 'Jouer',
  'tab.puzzles': 'Problèmes',
  'tab.learn': 'Apprendre',
  'tab.community': 'Communauté',
  'tab.more': 'Plus',
  'panel.play': 'Jouez aux échecs',
  'panel.games': 'Vos parties',
  'panel.watch': 'Regarder',
  'panel.bots': 'Robots',
  'panel.analysis': 'Analyse',
  'panel.puzzles': 'Problèmes',
  'panel.rush': 'Rush de problèmes',
  'panel.lessons': 'Leçons',
  'panel.tournaments': 'Tournois',
  'panel.challenges': 'Défis',
  'panel.friends': 'Amis',
  'panel.messages': 'Messages',
  'panel.forums': 'Forums',
  'panel.clubs': 'Clubs et équipes',
  'panel.profile': 'Profil',
  'panel.settings': 'Réglages',
  'panel.upgrade': 'Améliorer',
  'panel.moderation': 'Modération',
  'sub.play': 'Échecs sans classement',
  'sub.games': 'Résultats et coups',
  'sub.watch': 'Parties en direct et reprises',
  'sub.bots': 'L’échelle des robots',
  'sub.analysis': 'Échiquier et moteur',
  'sub.puzzles': 'Un coup à la fois',
  'sub.rush': 'Course au chrono',
  'sub.lessons': 'Exercices courts',
  'sub.tournaments': 'Arène et suisse',
  'sub.challenges': 'Invitez un joueur',
  'sub.friends': 'Votre cercle',
  'sub.messages': 'Discussions privées',
  'sub.forums': 'La vie de la communauté',
  'sub.clubs': 'Équipes et clubs',
  'sub.profile': 'Votre bilan',
  'sub.settings': 'Échiquier et jeu',
  'sub.upgrade': 'Offres et reçus',
  'sub.moderation': 'Franc jeu et signalements',
  'play.newGame': 'Nouvelle partie',
  'play.gameType': 'Type de partie',
  'play.live': 'En direct',
  'play.daily': 'Quotidienne',
  'play.timeControl': 'Cadence',
  'play.minutes': 'Minutes',
  'play.increment': 'Incrément',
  'play.variant': 'Variante',
  'play.rated': 'Partie classée',
  'play.casual': 'Amicale',
  'play.quickMatch': 'Partie rapide',
  'play.playOnline': 'Jouer en ligne',
  'play.invite': 'Inviter un ami',
  'play.openGames': 'Parties ouvertes',
  'play.noOpenGames': 'Aucune partie ouverte',
  'play.playBot': 'Jouer contre un robot',
  'play.gameCode': 'Un code de partie ?',
  'play.opponent': 'Votre adversaire',
  'board.flip': 'Retourner l’échiquier',
  'board.moves': 'Coups',
  'board.resign': 'Abandonner',
  'board.draw': 'Proposer nulle',
  'board.hint': 'Indice',
  'board.arrows': 'Flèches',
  'board.promote': 'Choisir la pièce',
  'board.cancel': 'Annuler',
  'board.sound': 'Son',
  'board.captured': 'Pièces prises',
  'board.toMove': 'Aux blancs',
  'board.movesTitle': 'Coups',
  'board.closeSheet': 'Fermer les coups',
  'settings.language': 'Langue',
  'settings.languageHint': 'Menus, dates et nombres',
  'settings.auto': 'Auto (langue du navigateur)',
  'settings.partly': 'Traduction partielle',
  'settings.guestStored': 'Enregistré dans ce navigateur',
  'settings.accountStored': 'Enregistré sur votre compte',
  'settings.board': 'Échiquier',
  'upgrade.plans': 'Offres',
  'upgrade.free': 'Gratuit',
  'upgrade.month': 'par mois',
  'upgrade.year': 'par an',
  'upgrade.choose': 'Choisir cette offre',
  'upgrade.current': 'Offre actuelle',
  'upgrade.reason': 'Pourquoi changer',
}

const fr: Partial<Record<string, string>> = { ...frBase }

const ar: Partial<Record<string, string>> = {}
const he: Partial<Record<string, string>> = {}

const extraRegisteredLangs = new Set<string>()
/** Client bundles register the heavy extra tables on demand (one dynamic
 *  import per language) so first load ships English + the base tables only.
 *  Tests and the worker import the full tables directly, so this stays a
 *  no-op shape change: TRANSLATIONS already holds every language. */
export function registerExtraTranslations(tables: Partial<Record<LanguageCode, Partial<Record<string, string>>>>) {
  for (const [code, table] of Object.entries(tables)) {
    if (extraRegisteredLangs.has(code)) continue
    extraRegisteredLangs.add(code)
    if (!table) continue
    const lang = code as LanguageCode
    TRANSLATIONS[lang] = { ...TRANSLATIONS[lang], ...table }
    if (lang === 'en') Object.assign(EN, table)
  }
}

export const TRANSLATIONS: Record<LanguageCode, Partial<Record<string, string>>> = {
  en,
  hi,
  es,
  pt,
  fr,
  ar,
  he,
}

export type Translator = {
  language: LanguageCode
  /** Translate a key, filling `{name}` slots. Missing keys come back in English. */
  t: (key: TranslationKey, values?: Record<string, string | number>) => string
  /** Keys that fell back to English in this session. */
  missing: () => TranslationKey[]
  /** True when at least one key needed the English fallback. */
  partly: boolean
}

export function fill(text: string, values?: Record<string, string | number>) {
  if (!values) return text
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  )
}

export function translate(
  language: LanguageCode,
  key: string,
  values?: Record<string, string | number>,
) {
  const table = TRANSLATIONS[language] ?? EN
  return fill(table[key] ?? EN[key] ?? key, values)
}

/** Translate a dynamic key built by the catalog (bot names, lessons, puzzles). */
export function translateKey(
  language: LanguageCode,
  key: string,
  values?: Record<string, string | number>,
) {
  return translate(language, key, values)
}

export function createTranslator(language: LanguageCode): Translator {
  const missing = new Set<TranslationKey>()
  return {
    language,
    t(key, values) {
      const table = TRANSLATIONS[language] ?? EN
      if (!table[key]) missing.add(key as TranslationKey)
      return translate(language, key, values)
    },
    missing: () => [...missing],
    get partly() {
      return missing.size > 0
    },
  }
}

/** Keys missing from one language, for the coverage test and the Settings note. */
export function missingKeys(language: LanguageCode): TranslationKey[] {
  if (language === 'en') return []
  const table = TRANSLATIONS[language] ?? {}
  return EN_KEYS.filter((key) => !table[key as string] || !String(table[key as string]).trim())
}

export type PluralForms = { one: string; other: string }

/** Pick a plural form for the count. Uses Intl.PluralRules when it exists. */
export function plural(count: number, forms: PluralForms, language: LanguageCode = 'en') {
  let category: string = count === 1 ? 'one' : 'other'
  try {
    category = new Intl.PluralRules(language).select(count)
  } catch {
    category = count === 1 ? 'one' : 'other'
  }
  return category === 'one' ? forms.one : forms.other
}

export function formatDate(
  value: number | Date,
  language: LanguageCode,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
) {
  return new Intl.DateTimeFormat(localeFor(language), options).format(new Date(value))
}

export function formatTime(value: number | Date, language: LanguageCode) {
  return new Intl.DateTimeFormat(localeFor(language), {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}

/** Clock text: mm:ss under an hour, h:mm:ss above it. Digits stay ASCII like chess clocks. */
export function formatClock(ms: number) {
  const clamped = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(clamped / 3600)
  const minutes = Math.floor((clamped % 3600) / 60)
  const seconds = clamped % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`
}

export function formatNumber(value: number, language: LanguageCode) {
  return new Intl.NumberFormat(localeFor(language)).format(value)
}

export function localeFor(language: LanguageCode) {
  return language
}

const GUEST_KEY = 'rook.language'

type Storage = {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

export function guestLanguage(storage: Storage | null | undefined): LanguageChoice {
  try {
    const value = storage?.getItem(GUEST_KEY)
    return isLanguageChoice(value) ? value : 'auto'
  } catch {
    return 'auto'
  }
}

export function saveGuestLanguage(
  storage: Storage | null | undefined,
  choice: LanguageChoice,
) {
  try {
    storage?.setItem(GUEST_KEY, choice)
  } catch {
    // A browser with storage turned off keeps the language for this visit only.
  }
}
