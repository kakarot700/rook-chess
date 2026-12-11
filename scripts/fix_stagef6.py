import pathlib
p = pathlib.Path('src/app/App.tsx')
lines = p.read_text().split('\n')
# The ternary's final else branch is "<div className=\"game-layout\"> ... </div>" then "      )}" appears MANY times for nested ternaries.
# Strategy: find line 1582-ish game-layout div, then track div depth from there to find its matching close at same indent (8 spaces "</div>"), then the next line should be "      )}" — insert </Suspense> AFTER that.
start = next(i for i,l in enumerate(lines) if '<div className="game-layout">' in l)
print('game-layout at', start+1)
depth = 0
for j in range(start, len(lines)):
    line = lines[j]
    depth += line.count('<div') - line.count('</div>')
    if j > start and depth == 0:
        print('div closes at line', j+1, repr(line))
        print('next:', repr(lines[j+1]), repr(lines[j+2]))
        lines.insert(j+2, '        </Suspense>')
        break
else:
    raise SystemExit('no close')
p.write_text('\n'.join(lines))
print('inserted')
