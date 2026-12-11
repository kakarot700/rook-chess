import pathlib
p = pathlib.Path('src/app/App.tsx'); s = p.read_text()
s = s.replace("""      liveEngine = engine
    let live = true
    void engine.result.then((best) => {""",
"""      liveEngine = engine
    void engine.result.then((best) => {""")
# review modal close is followed by phoneSheet, not footer
old = """          </section>
        </div>
      )}
      {phoneSheet && ("""
assert old in s
s = s.replace(old, """          </section>
        </div>
        </Suspense>
      )}
      {phoneSheet && (""")
p.write_text(s); print('ok')
