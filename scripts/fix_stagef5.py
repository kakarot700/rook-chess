import pathlib
p = pathlib.Path('src/app/App.tsx')
lines = p.read_text().split('\n')
# remove wrongly inserted line at 2614 (1-indexed)
assert lines[2613].strip() == '</Suspense>', lines[2613]
del lines[2613]
# true end: search backwards from {searching for the ternary close "        )}" preceded by "</div>" at 8-space indent
for i,l in enumerate(lines):
    if '{searching && (' in l:
        print('searching at line', i+1)
        for j in range(i-1, i-25, -1):
            print(j+1, repr(lines[j]))
        break
p.write_text('\n'.join(lines))
