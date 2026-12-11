import pathlib

FIXES = {
    'src/shared/i18n-extra6.ts': [
        ("'board.squarePiece': '{المربع} {color} {القطعة}',",
         "'board.squarePiece': '{square} {color} {piece}',"),
        ("'board.squarePiece': '{משבצת} {color} {כלי}',",
         "'board.squarePiece': '{square} {color} {piece}',"),
        ("'play.opponent': 'خاصّتك opponent',",
         "'play.opponent': 'خصمك',"),
        ("'play.opponent': 'שלך opponent',",
         "'play.opponent': 'היריב שלך',"),
        ("'common.yourGames': 'خاصّتك المباريات',",
         "'common.yourGames': 'مبارياتك',"),
        ("'common.yourGames': 'שלך משחקים',",
         "'common.yourGames': 'המשחקים שלך',"),
    ],
}

for path, pairs in FIXES.items():
    p = pathlib.Path(path); s = p.read_text()
    for old, new in pairs:
        if old in s:
            s = s.replace(old, new, 1)
            print('fixed:', old[:55])
        else:
            print('NOT FOUND:', old[:55])
    p.write_text(s)
