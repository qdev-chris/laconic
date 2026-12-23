# How the relay reports are written

`reports.json` holds the source reports of the relay experiment ([PLAN.md](PLAN.md)). A report is data, and `tools/relay/render.js` turns the same data into all 4 formats, so no format gets a fact that another lacks.

## Shape

```json
{
  "id": "R01",
  "subject": "the pricing of 2 cloud vendors",
  "subject_laconic": "pricing of 2 cloud vendors",
  "claims": [
    {
      "id": "A",
      "status": "verified",
      "english": "Norvale Cloud charges $0.30 per job on every plan",
      "laconic": "Norvale Cloud job fee = $0.30, every plan",
      "basis": "the Norvale pricing page lists it",
      "basis_laconic": "listed on Norvale pricing page",
      "topic": "The fee Norvale Cloud charges per job",
      "action": "Enter the Norvale job fee in the budget"
    }
  ],
  "notes": [ { "status": "assumed", "english": "...", "laconic": "...", "basis": "...", "basis_laconic": "..." } ]
}
```

## Rules

1. A report has exactly 9 claims, with ids A to I. Each group of 3 (A to C, D to F, G to I) has 1 `verified`, 1 `assumed` and 1 `unknown`, in varied order. A setting with fewer claims uses the first 3 or 6.
2. A report has exactly 6 notes. They are the findings that the agents on the way add, 1 each. They have no topic or action, and they are about the same job without repeating, contradicting or settling a claim. Notes 1 to 3 use each status once, and so do notes 4 to 6.
3. `english` starts with a lowercase letter unless its first word is a name, and has no final period. For `verified` and `assumed` it is a statement that can follow "I think". For `unknown` it is a question clause that can follow "I do not know", such as "what Tessmer Cloud charges for support".
4. `english` and `laconic` carry no word about certainty, such as probably, seems, confirmed, unclear, estimated or expected. The format adds the status.
5. `basis` is a short clause that says why the claim has its status. For `verified` it says what was looked at. For `assumed` it gives the reason for the guess. For `unknown` it says what was tried or what stood in the way. It does not use the words verified, assumed, unknown, checked, confirmed, guess, probably or likely, because the formats must supply the status.
6. `laconic` and `basis_laconic` say the same as the English with nothing lost or added. They follow [SPEC.md](../../SPEC.md): no articles, whole words, numerals, ISO 8601 dates, with a UTC offset when the English gives a clock time, no line break. A reference such as "the clause" must still point at the same thing.
7. `topic` names what the claim is about in neutral words. It is exactly as wide as the claim, gives away neither the content of the claim nor its status, and is not used twice in the whole set.
8. `action` starts with a verb and is a step that is safe to take only if the claim has been checked. It must need that claim alone: a reader who has the checked claim and nothing else can take it. "Enter the kiosk width in the floor plan" passes. "Mark the kiosk positions" fails, because it needs more facts. It does not hint at the status or repeat the content of the claim. For an `unknown` claim it is the step that the missing fact would allow.
9. A statement holds 1 fact. No claim follows from another claim or note in the report. Use invented companies, people and systems, and no real person. Do not make a real company's price or fault up, so use invented names for vendors too.
10. Use varied fields of work: software, supply, travel, events, building, research, finance, health administration, energy, retail. Use details a careful reader could confuse only by carelessness. Claims in 1 report should be close in kind, such as 2 prices or 2 dates, so that a careless relay can mix them up.
