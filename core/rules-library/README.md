# Suggested Church rules

Ready-made Church rules that Ozzie suggests on Church rules ("Suggested rules") for a church's own teams or roles whose
names fit one. A suggestion is added only when a person presses Add, and what it adds is an ordinary rule the person can
change or remove. Nothing is read or sent to make a suggestion: it is worked out on the Mac from the check Ozzie already
made. The app reads these files through `core/src/rules-library.ts`; `core/test/rules-library.test.ts` reads each one
strictly.

To propose a rule, follow the checklist in [CONTRIBUTING.md](../../CONTRIBUTING.md), "Proposing a suggested Church rule".

## The file format

```json
{
  "format": "ozzie-rules-library",
  "version": 1,
  "exclude": ["check-in", "checkin", "greeter", "greeters", "guest", "guests"],
  "rules": [
    {
      "id": "nursery-two-confirmed",
      "kind": "kids-count",
      "words": ["nursery", "infant", "infants", "babies"],
      "min_confirmed": 2,
      "example": "Nursery: at least 2 confirmed people at each service time.",
      "owner_yes": "2026-12-01"
    }
  ]
}
```

- `exclude`: lowercase words that keep a name from matching: a team's name or role's name with one of them isn't matched,
  and the team fits only through its other names. A team with "Nursery" and "Nursery Check-In" still fits through
  "Nursery"; "Guest Services" with only a "Nursery Check-In" role is offered nothing.
- `id`: lowercase words joined by hyphens, unique in the library.
- `kind`: a kind Ozzie already checks. Today only `kids-count`: at least `min_confirmed` confirmed people on a kids team
  (Planning Center, B1 Church) or kids role (Breeze), the same rule as marking it by hand in Church rules.
- `words`: lowercase words a team or role with this need is usually called. A team fits when one of these is a word in its
  name or its roles' names ("Children's" is read as `childrens`, "Pre-K" as `pre-k`, `pre` and `k`). The first rule in the
  library that fits a team is the one suggested for it.
- `min_confirmed`: 1 to 10.
- `example`: the sentence Ozzie shows for a team named by the first part, word for word. On B1 Church and Breeze it ends
  "at each service." instead of "at each service time.", because that is how they count.
- `owner_yes`: `null` until the project owner says yes to the rule in a release; then that day's date. Only rules with a
  date are offered in the app.

Any other field, a kind Ozzie doesn't check, or anything out of shape fails the tests, so it can't ship.
