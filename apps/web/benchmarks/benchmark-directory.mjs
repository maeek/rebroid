const number = i => String(i).padStart(5, '0')

export function seedBenchmarkDirectory(db, users, groups) {
  const group = db.prepare("INSERT INTO groups VALUES (?, ?, '', '{}', '{}', '', '')")
  const user = db.prepare(`INSERT INTO users (id, username, name, disabled, password_change_required,
    session_version, accent_color, password_hash, mfa_recovery_codes_json, created_at, updated_at)
    VALUES (?, ?, ?, 0, 0, 1, 'blue', '', '[]', '', '')`)
  const membership = db.prepare('INSERT INTO group_memberships VALUES (?, ?, ?)')
  db.transaction(() => {
    db.prepare("DELETE FROM users WHERE id LIKE 'operator-%'").run()
    db.prepare("DELETE FROM groups WHERE id LIKE 'team-%'").run()
    for (let i = 0; i < groups; i++) group.run('team-' + number(i), 'Team ' + number(i))
    for (let i = 0; i < users; i++) {
      const id = 'operator-' + number(i)
      user.run(id, id, 'Operator ' + number(i))
      const firstGroup = (i * 7919 + 373) % groups
      for (let position = 0; position < 3; position++) {
        membership.run(id, 'team-' + number((firstGroup + position) % groups), position)
      }
    }
  })()
}
