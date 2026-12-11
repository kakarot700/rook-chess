import pathlib
p = pathlib.Path('src/app/App.tsx'); s = p.read_text()
# The Suspense close was inserted after the ternary close; it must be BEFORE the ternary's closing )}
# Move </Suspense> to just before the "      )}" that ends the panel ternary, i.e. remove current and re-add correctly.
s = s.replace("""        </div>
      )}
        </Suspense>
      {searching && (""",
"""        </div>
        </Suspense>
      )}
      {searching && (""")
p.write_text(s); print('ok')
