# Contributing to Ozzie

Thank you for helping. Ozzie does a church's computer "table work" so people
have more time for people. It prepares and surfaces; people decide and people
send. Contributions are welcome when they fit inside the rules below.

## Rules that are not up for change

These are safety boundaries, not settings. A change that weakens one will not
be merged.

- **Reads, and only the one change a person confirms.** Ozzie reads Planning
  Center with a fixed list of GET requests. Its only write is the closed list
  in `core/native-auth/src/change.rs`: adding one person to an open role as
  unconfirmed, and taking that same person off again while the request is
  unsent, each only after a person confirms that one change on screen, and
  off unless the church turns it on. A change that adds another write, lets a
  model, a schedule or another app start one, or skips the confirmation will
  not be merged. B1 Church, Breeze and Genesis are read with GET requests only
  (`core/church-systems/`) and have no write at all. There is no tool that
  sends a message.
- **The names Ozzie reads never go to an AI model.** Models see placeholders;
  names are put back on the Mac. Background-check facts never go to a model at
  all, even as placeholders.
- **No scoring or ranking of people**, and no labels such as "at risk".
  Findings are facts with a source and a check time. Uncertainty is labeled
  "Worth a look".
- **No generated prayers, sermons, devotionals or scripture**, and nothing
  that speaks to a church member as if it were a pastor or a friend.
- **No secrets in the repository.** Keys and tokens live in the environment
  or the macOS Keychain only.
- **Every safety check lives in this open repository**, so it works the same
  for a church that runs Ozzie on its own.

## Plain language

Everything a church leader reads is plain English. Don't use "skills",
"sessions", "agent", "log", "connector" or "harness" in the app's wording.
Buttons name the person and the effect ("Copy draft", "Looks good — start
it"), never a bare "Approve".

## Before you open a pull request

To add a read-only tool, a procedure or another AI model, start with
[core/docs/extending.md](core/docs/extending.md): it names every file each
change touches and what is closed on purpose.

1. Open an issue first for anything larger than a small fix, so the approach
   can be agreed before you spend time on it.
2. Write a test with fixed, fictional data for any finding or rule you add or
   change. Never use a real person's details in a test, an issue or a
   screenshot.
3. Run the checks the CI runs (see the README, "Build and run"): typecheck,
   lint, the TypeScript tests and the native tests.
4. A change to what Ozzie reads from Planning Center, to what is sent to a
   model, or to anything in the rules above needs a second, independent
   review. Say so in the pull request.

## Proposing a suggested Church rule

Church rules shows a few ready-made rules ("Suggested rules") for a church's
own teams or roles whose names fit one, for example "Nursery: at least 2
confirmed people at each service time." Each is added only when a person
presses Add, and they can change or remove it afterwards. The rules live in
[core/rules-library/](core/rules-library/README.md), which explains the file
format. Anyone can propose one by pull request. Copy this checklist into the
pull request and tick each line:

- [ ] **A kind Ozzie already checks.** The rule uses a kind listed in
      `LIBRARY_KINDS` (`core/src/rules-library.ts`). A new kind of check is a
      separate change with its own issue and tests, not a library rule.
- [ ] **True for every church system.** The sentence is true on Planning
      Center, B1 Church and Breeze, as each one really counts (Planning Center
      at each service time; B1 Church by team; Breeze by role name), and the
      rule offers nothing on a system that can't check it (Genesis has no
      volunteer schedules).
- [ ] **Plain English.** One short sentence a church leader reads without
      help. None of the words the app never uses (see "Plain language").
- [ ] **No names.** No person's name, and no example church's real team or
      people, in the rule, its words or its example.
- [ ] **No scoring or ranking of people.** The rule counts roles and
      schedules. It never rates, ranks or labels a person.
- [ ] **Nothing on the never-list.** Nothing in
      [docs/handoff/NEVER-LIST.md](docs/handoff/NEVER-LIST.md): no message
      sent, no pastoral or spiritual content, no change to a church's system.
- [ ] **Matching words that fit.** The `words` are the church's own words a
      team or role with this need is usually called, lowercase, and you have
      thought about teams they would wrongly fit. A team or role name
      with one of the library's `exclude` words (one that greets families at
      the door) isn't matched; add to them rather than narrowing a rule.
- [ ] **Tests pass.** `core/test/rules-library.test.ts` reads every file in
      the library strictly and checks each `example` is the sentence Ozzie
      says for it.
- [ ] **Left for the project owner.** Leave `owner_yes` as `null`. A rule is
      offered in the app only after an independent review and the project
      owner's yes for that rule in a release, which sets `owner_yes` to that
      day's date.

## Licence

Ozzie is licensed under Apache-2.0. By contributing you agree that your
contribution is licensed under the same terms.
