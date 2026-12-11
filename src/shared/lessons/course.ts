import type { Lesson } from '../lessons'

export const LESSON_CHAPTERS: { id: string; title: string; lessonIds: string[] }[] = [
  { id: 'pieces', title: 'Piece moves and values', lessonIds: ['how-knights-move','how-bishops-move','how-rooks-move','queens-and-kings','piece-values','captures-and-defence'] },
  { id: 'mates', title: 'Basic mates', lessonIds: ['back-rank','mate-in-one','king-and-queen-mate','king-and-rook-mate','ladder-mate','mate-in-two','smothered'] },
  { id: 'tactics', title: 'Tactics', lessonIds: ['forks','pins','skewers','discovered-attacks','double-check','deflection','removing-the-defender'] },
  { id: 'openings', title: 'Opening ideas', lessonIds: ['control-the-centre','develop-your-pieces','king-safety-early','opening-traps'] },
  { id: 'endgames', title: 'Endgame basics', lessonIds: ['promotion','pawn-endings','rook-endings','stalemate-tricks','conversion'] },
]

const read = (title: string, text: string) => ({ title, text })
const drill = (title: string, text: string, puzzleId: string) => ({ title, text, puzzleId })

export const COURSE_LESSONS: Lesson[] = [
  {
    id: 'how-knights-move', title: 'How knights move', level: 'Beginner',
    summary: 'Knights jump in an L shape and leap over other pieces. Practise the jump.',
    minutes: 4,
    steps: [
      read('The L jump', 'A knight moves two squares in one direction and one square sideways, in any combination. It is the only piece that can jump over others.'),
      drill('Jump to the fork square', 'White to move. Move the knight to the square that checks the king and attacks the queen.', 'knight-fork-queen'),
      read('Knights love outposts', 'A knight on a square where no pawn can chase it away is worth more than its face value.'),
    ],
  },
  {
    id: 'how-bishops-move', title: 'How bishops move', level: 'Beginner',
    summary: 'Bishops slide diagonally and stay on one colour. Use the long diagonal.',
    minutes: 4,
    steps: [
      read('Diagonal sliders', 'A bishop moves any distance diagonally. One bishop guards only light or only dark squares for the whole game.'),
      drill('Attack the pinned knight', 'White to move. Use the bishop and pawn idea to win the pinned knight.', 'attack-the-pinned-knight'),
      read('Good bishops', 'A bishop is strongest when its own pawns sit on the opposite colour.'),
    ],
  },
  {
    id: 'how-rooks-move', title: 'How rooks move', level: 'Beginner',
    summary: 'Rooks slide in straight lines. Get them to open files and the back rank.',
    minutes: 4,
    steps: [
      read('Straight lines', 'A rook moves any distance along a rank or a file. Two rooks together are very strong.'),
      drill('Rook to the back rank', 'White to move. The black king is trapped behind its pawns. Deliver the rook mate.', 'rook-back-rank'),
      read('Open files', 'A rook in front of a pawn chain has little to do. Put rooks on files with no pawns of their own.'),
    ],
  },
  {
    id: 'queens-and-kings', title: 'Queens and kings', level: 'Beginner',
    summary: 'The queen combines rook and bishop moves. The king moves one square and must stay safe.',
    minutes: 5,
    steps: [
      read('The strongest piece', 'The queen moves like a rook and a bishop together. Do not bring it out too early only to be chased away.'),
      drill('Queen mate in one', 'White to move. Find the queen checkmate on the back rank.', 'queen-back-rank'),
      read('The king is precious', 'In the opening, castle early, usually kingside, so the king hides behind its pawns.'),
    ],
  },
  {
    id: 'piece-values', title: 'Piece values', level: 'Beginner',
    summary: 'Pawn 1, knight and bishop 3, rook 5, queen 9. Trade wisely with these numbers.',
    minutes: 4,
    steps: [
      read('The exchange rates', 'A common guide: pawn = 1, knight = 3, bishop = 3, rook = 5, queen = 9. Two minor pieces are roughly worth a rook and a pawn.'),
      drill('Win the queen by fork', 'White to move. Fork the king and the queen with the knight; the queen is worth far more than the knight.', 'knight-fork-queen'),
      read('Values are guides', 'A knight on the rim may be worth less than 3. A passed pawn near queening is worth more than 1.'),
    ],
  },
  {
    id: 'captures-and-defence', title: 'Captures and defence', level: 'Beginner',
    summary: 'Before you capture, ask who defends the square. Hanging pieces lose games.',
    minutes: 5,
    steps: [
      read('Seeing recaptures', 'Every capture should be followed by the question: can they take back? If yes, count the material before you go.'),
      drill('Pawn attacks the pinned knight', 'White to move. Attack the defender that cannot move because it is pinned.', 'pawn-attacks-the-pinned-knight'),
      read('Count defenders', 'A piece defended once and attacked twice will fall. Add a defender or move it.'),
    ],
  },
  {
    id: 'mate-in-one', title: 'Mate in one', level: 'Beginner',
    summary: 'See the final blow: checkmate in a single move with queen or rook.',
    minutes: 5,
    steps: [
      read('One move to mate', 'Most mate-in-one puzzles share a shape: the king has no flight squares, so one checking move ends it.'),
      drill('Queen mate', 'White to move and mate in one. Use the queen to cover the escape squares.', 'queen-mate-21'),
      drill('Black mates too', 'Black to move. The same idea works for the second player; find the mating move.', 'black-rook-back-rank'),
    ],
  },
  {
    id: 'king-and-queen-mate', title: 'King and queen mate', level: 'Beginner',
    summary: 'Queen and king against a lone king always mates. Drive the king to the edge, then mate.',
    minutes: 6,
    steps: [
      read('Shrink the box', 'Bring your king close, then use the queen to cut the enemy king off rank by rank until it touches the edge.'),
      drill('Queen beside the king', 'White to move. Mate in one with the queen next to the enemy king.', 'queen-mate'),
      read('Do not stalemate', 'If the lone king has no legal move and is not in check, the game is drawn. Give it a square if you must.'),
    ],
  },
  {
    id: 'king-and-rook-mate', title: 'King and rook mate', level: 'Beginner',
    summary: 'King and rook also always mate a lone king. The rook checks from a distance.',
    minutes: 6,
    steps: [
      read('The rook ladder box', 'Use the rook to seal one rank at a time and march your king in. The rook does the checking from afar.'),
      drill('Rook mate in one', 'White to move. Finish with the rook on the edge rank.', 'rook-mate'),
      read('Edge and corner', 'A lone king is easiest to mate against the edge of the board, hardest in the centre.'),
    ],
  },
  {
    id: 'ladder-mate', title: 'The ladder mate', level: 'Beginner',
    summary: 'Two rooks, or rook and queen, climb the board rung by rung and mate on the edge.',
    minutes: 5,
    steps: [
      read('Climb rung by rung', 'Alternate rook checks on the rank in front of the king. Each check pushes it one rank toward the edge.'),
      drill('Ladder mate', 'White to move. Climb the ladder and mate on the last rank.', 'ladder-mate'),
      read('Cover the flight', 'The second rook covers the rank the king wants to escape to. That is the whole pattern.'),
    ],
  },
  {
    id: 'mate-in-two', title: 'Mate in two', level: 'Intermediate',
    summary: 'When one check is not enough, force the defender away and mate next move.',
    minutes: 7,
    steps: [
      read('Two forcing moves', 'A mate in two usually starts with a check or sacrifice that leaves the king only one reply.'),
      drill('Mate in two', 'White to move. Find the first move of the forced mate.', 'mate-in-two'),
      read('Check the king first', 'In tactics, always look at checks first. They limit the opponent to a handful of replies.'),
    ],
  },
  {
    id: 'smothered', title: 'The smothered mate', level: 'Advanced',
    summary: 'A knight checkmates a king smothered by its own pieces after a queen sacrifice.',
    minutes: 8,
    steps: [
      read('The pattern', 'A knight on f7 mates a king on h8 when every escape square is blocked by the king’s own army.'),
      drill('Sacrifice first', 'White to move. Give up the queen to force the rook onto g8, then deliver the knight mate.', 'smothered-mate'),
      read('Why it works', 'The queen sacrifice deflects the only defender. After Rxg8 the king is smothered and Nf7 is checkmate.'),
    ],
  },
  {
    id: 'forks', title: 'Knight forks', level: 'Beginner',
    summary: 'Put king and a loose piece on two knight squares at once and win material.',
    minutes: 6,
    steps: [
      read('The shape of a fork', 'A knight fork works because a check must be answered. The second attacked piece can be collected next move.'),
      drill('Fork the queen', 'White to play. Find the knight jump that checks the king and attacks the queen.', 'knight-fork-queen'),
      drill('Fork the rook', 'White to play. The same shape wins a rook this time.', 'knight-fork-rook'),
    ],
  },
  {
    id: 'pins', title: 'Pins', level: 'Intermediate',
    summary: 'A pin freezes a piece to the king or queen behind it. Attack the frozen piece.',
    minutes: 6,
    steps: [
      read('Frozen pieces', 'When a piece cannot move without exposing the king, it is absolutely pinned. Other pieces pinned to a queen can still move, but lose the queen.'),
      drill('Attack the pinned knight', 'White to move. Attack the piece that cannot run away.', 'attack-the-pinned-knight'),
      read('Pin along lines', 'Pins happen on ranks, files and diagonals. Look along every line through the enemy king.'),
    ],
  },
  {
    id: 'skewers', title: 'Skewers', level: 'Intermediate',
    summary: 'Attack the valuable piece so it must move, exposing the piece behind it.',
    minutes: 6,
    steps: [
      read('Through the king', 'When the king is in front, it has to step aside and the piece behind is lost. Look down files and diagonals.'),
      drill('Win the queen', 'White to move. Check the king so the queen behind it becomes reachable.', 'skewer-the-queen-2'),
      read('Mirror of a pin', 'A skewer attacks a valuable front piece so the piece behind it is lost. Look down files and diagonals.'),
    ],
  },
  {
    id: 'discovered-attacks', title: 'Discovered attacks', level: 'Intermediate',
    summary: 'Move one piece to uncover an attack from a rook, bishop or queen behind it.',
    minutes: 6,
    steps: [
      read('Uncover the battery', 'A discovered attack appears when a blocking piece steps aside and a slider behind it suddenly attacks.'),
      drill('Discovered attack', 'White to move. Move the blocker with threat so the rook line opens.', 'discovered-attack-3'),
      read('Double purpose', 'The moving piece can also give check. Then the defender must answer the check and loses material.'),
    ],
  },
  {
    id: 'double-check', title: 'Double check', level: 'Intermediate',
    summary: 'Two pieces give check at once. The king must move, so material often falls.',
    minutes: 6,
    steps: [
      read('The king must move', 'Against double check, blocking or capturing one checker is not enough. The king has to step away.'),
      drill('Double check', 'White to move. Give double check and then collect the loose piece.', 'double-check-3'),
      read('Forcing king moves', 'Double check is a forcing tool: it drives the king somewhere you choose.'),
    ],
  },
  {
    id: 'deflection', title: 'Deflection', level: 'Advanced',
    summary: 'Lure a defender away from the square it guards, then strike there.',
    minutes: 7,
    steps: [
      read('Pull the guard away', 'If a rook guards the mating square, attack it or offer a sacrifice it must accept elsewhere.'),
      drill('Deflect the rook', 'White to move. Deflect the defender and take the target.', 'deflect-the-rook'),
      read('Decoy and deflect', 'Deflection moves the guard sideways; a decoy pulls it to a specific square. Both clear the way.'),
    ],
  },
  {
    id: 'removing-the-defender', title: 'Removing the defender', level: 'Advanced',
    summary: 'Capture or drive off the piece that guards the weak square, then take on that square.',
    minutes: 7,
    steps: [
      read('Overloaded guards', 'A defender guarding two squares can be overloaded. Attack one job and the other falls.'),
      drill('Remove the defender', 'White to move. Remove the guard first, then finish.', 'remove-the-defender-2'),
      read('Mate threats', 'Many removing-the-defender puzzles end in mate once the guard is gone.'),
    ],
  },
  {
    id: 'control-the-centre', title: 'Control the centre', level: 'Beginner',
    summary: 'Pawns and pieces in the centre control the most squares and develop fastest.',
    minutes: 5,
    steps: [
      read('Why the centre', 'The four central squares e4, d4, e5 and d5 are the crossroads of the board. Pieces there reach both wings quickly.'),
      drill('Fight for the centre', 'White to move. Open with the forcing idea from the centre.', 'queen-to-the-back-rank'),
      read('Pawn first', 'On move one, a central pawn usually beats a flank pawn because it opens lines for a bishop and queen.'),
    ],
  },
  {
    id: 'develop-your-pieces', title: 'Develop your pieces', level: 'Beginner',
    summary: 'Knights and bishops want useful squares early. Do not move the same piece twice.',
    minutes: 5,
    steps: [
      read('Bring everyone out', 'In the first moves, develop knights and bishops toward the centre. A developed piece attacks; a piece on its home square waits.'),
      drill('Develop with a threat', 'White to move. Find the developing move with teeth.', 'knight-fork-3'),
      read('Queens wait', 'Bring the queen out only when she has a clear job. Early queen sorties often waste moves.'),
    ],
  },
  {
    id: 'king-safety-early', title: 'King safety early', level: 'Intermediate',
    summary: 'Castle before the centre opens and keep the pawns in front of your king still.',
    minutes: 6,
    steps: [
      read('Castle early', 'Castling moves the king behind pawns and connects the rooks. Most strong players castle within the first ten moves.'),
      drill('The back-rank warning', 'Black to move. Deliver the back-rank mate that punishes an uncastled king.', 'black-rook-third-rank'),
      read('Luft', 'One pawn move in front of a castled king gives the king an escape square. That tiny luft defeats back-rank mates.'),
    ],
  },
  {
    id: 'opening-traps', title: 'Opening traps', level: 'Intermediate',
    summary: 'Early forks and pins win material before the game really starts.',
    minutes: 6,
    steps: [
      read('Traps are tactics', 'Opening traps are just forks, pins and skewers played early. The defence is development, not memorisation.'),
      drill('Fork in the opening', 'White to move. Use the knight fork idea from the opening.', 'knight-fork-3'),
      read('Check the obvious', 'Before every developing move, ask: does it hang a fork? One glance saves a piece.'),
    ],
  },
  {
    id: 'pawn-endings', title: 'King and pawn endings', level: 'Intermediate',
    summary: 'With only kings and pawns, opposition and the square of the pawn decide everything.',
    minutes: 7,
    steps: [
      read('Opposition', 'Kings facing each other with one square between them: the side that must give way loses ground. The opposition wins key squares.'),
      drill('King and pawn wins', 'White to move. Use the king and pawn to outflank and queen.', 'promote-now'),
      read('The rook pawn caveat', 'A rook pawn against a cornered king can be drawn. Know the exceptions to the rules.'),
    ],
  },
  {
    id: 'rook-endings', title: 'Rook endings', level: 'Intermediate',
    summary: 'Rooks belong behind passed pawns. Keep the rook active and cut the enemy king off.',
    minutes: 7,
    steps: [
      read('Behind the passer', 'Put your rook behind your own passed pawn, not in front of it. From behind, the rook pushes the pawn forward.'),
      drill('Rook ending mate', 'White to move. Finish the rook ending with the ladder idea.', 'ladder-mate-3'),
      read('Cut off the king', 'A rook on the seventh rank can fence the enemy king away from your pawn for good.'),
    ],
  },
  {
    id: 'stalemate-tricks', title: 'Stalemate tricks', level: 'Advanced',
    summary: 'When losing, aim for stalemate: no legal move and not in check means a draw.',
    minutes: 6,
    steps: [
      read('The saving draw', 'If the stronger side is careless, the weaker king can have no moves while not in check. That is stalemate, a draw.'),
      drill('Mate, not stalemate', 'White to move. Choose the mating move, not the stalemating one.', 'mate-not-stalemate-3'),
      read('Plenty of material, no moves', 'Even with a queen, careless checks can box the enemy king into stalemate. Always count its flight squares.'),
    ],
  },
  {
    id: 'conversion', title: 'Converting a won position', level: 'Intermediate',
    summary: 'Trade pieces, not pawns, and let the extra material do the work.',
    minutes: 5,
    steps: [
      read('Technique over tricks', 'With a big material lead, trade pieces, not pawns. Then use the extra pawns to force a queen.'),
      drill('Finish with mate in one', 'White to move. Convert the won position with a mate in one.', 'rook-mate'),
      read('Keep it simple', 'The shortest forcing win is usually the safest win. Avoid giving the opponent counterplay.'),
    ],
  },
]
