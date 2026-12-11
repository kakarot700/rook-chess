import pathlib
p = pathlib.Path('src/app/App.tsx'); s = p.read_text()
# fix practice engine block: remove duplicate let live, indent cleanup not needed for correctness but keep braces right
s = s.replace("""      liveEngine = engine
    let live = true
    void engine.result.then((best) => {""",
"""      liveEngine = engine
    void engine.result.then((best) => {""")
# close review Suspense: after </section> then </div> then )}  — add </Suspense> before )}
s = s.replace("""          </section>
        </div>
      )}
      <footer""",
"""          </section>
        </div>
        </Suspense>
      )}
      <footer""")
# check what follows review modal close
if '</Suspense>\n      )}\n      <footer' not in s:
    # try alternative: print context
    i = s.find('review-modal')
    print(s[i+1200:i+1800])
    raise SystemExit('review close pattern not found')
p.write_text(s); print('ok')
