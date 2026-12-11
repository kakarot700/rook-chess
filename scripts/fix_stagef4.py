import pathlib
p = pathlib.Path('src/app/App.tsx')
lines = p.read_text().split('\n')
# lines are 0-indexed; line 2771 (1-indexed 2772) area: find the wrongly placed </Suspense> before {searching
s = '\n'.join(lines)
wrong = """        </div>
        </Suspense>
      )}
      {searching && ("""
# remove it, restore plain close, then insert </Suspense> at the TRUE end: line 2624-2625 area "</div>\n        )}"
# From awk: relative 1043-1044 from 1582 => absolute 2624-2625
correct = """        </div>
        )}
        </Suspense>"""
assert wrong in s
s = s.replace(wrong, """        </div>
      )}
      {searching && (""")
lines = s.split('\n')
# find absolute line with "        )}" following game-layout close near end of ternary: search from line 2600
for i in range(2600, 2660):
    if lines[i].strip() == ')}':
        print('found close at', i+1, repr(lines[i-1]), repr(lines[i]))
        lines.insert(i+1, '        </Suspense>')
        break
else:
    raise SystemExit('not found')
p.write_text('\n'.join(lines))
print('ok')
