# Demo video script (3–4 minutes, your own voice)

Before you record:
- Open the live URL in a clean browser window. Have `Glowleaf_Input_Template.xlsx` and one broken file (e.g. `fixtures/F-05_unknown_creator.xlsx` from the repo) on your desktop.
- Have the **Settings** page ready to show the switches, but don't change them during the recording.
- Optional: start the demo campaign 3 minutes before the "demo" segment so everything has finished by the time you show it. Or start it live and narrate while it plays: it finishes in about 3 minutes.

---

## 0:00 – 0:20 · The problem (home page)

**Show:** the home page.

**Say:** "Glowleaf runs about four influencer campaigns a month, 12 to 15 creators each. Today the brand manager emails every creator and negotiates fees by hand. It takes about nine days, and one deal in four closes above the approved rate. Creator Desk takes the roster once and comes back once, inside two hours, and never above the approved maximum."

## 0:20 – 0:50 · Upload the official file

**Click:** *Choose file* → `Glowleaf_Input_Template.xlsx` → **Upload and start outreach**.

**Say:** "This is the official template, uploaded as-is. It's accepted, and one invitation has gone out to Riya at her standard fee of ten thousand rupees. Her address is on example.com, a reserved test domain, so the email is logged as simulated instead of being sent."

**Show:** the run page: *Accepted — 1 invitation sent*, the table row with **reminder in 29 min**, and the summary preview `INV-001 | PENDING | -`.

**Say:** "If she doesn't reply, she gets one reminder after 30 minutes and is marked no-response 30 minutes later. The summary is guaranteed inside two hours."

## 0:50 – 1:15 · A broken file sends nothing

**Click:** **Home** → choose `F-05_unknown_creator.xlsx` → **Upload**.

**Say:** "This file has an invitation for creator C999, who isn't on the creator list. The whole file is rejected, and nothing goes out to any creator. Every problem is listed by sheet and row with a fix, and the manager named in the file gets the same list by email."

**Show:** the red *Rejected — nothing was sent to creators* box and the problem grouped under *Invitations sheet · Row 4*.

## 1:15 – 2:40 · The demo campaign plays itself

**Click:** **Home** → **Run the demo campaign (sandbox)**.

**Say:** "This is a sandbox campaign with eight scripted creators. Every email is simulated, and the timers are shortened to one minute so you can watch it play out."

Narrate as outcomes land (the board refreshes on its own):
- **INV-101 CONFIRMED ₹10,000:** "Ananya said yes, so she's confirmed at the standard fee."
- **INV-102 CONFIRMED ₹12,000:** "Rohan named twelve thousand. That's inside his approved max, so it's a deal at his number."
- **INV-103 → COUNTERED → CONFIRMED ₹15,000:** "Priya asked for eighteen thousand, above her max. The system came back once with exactly her max, fifteen thousand, and she accepted."
- **INV-104 DECLINED:** "Vikram asked for twenty-five thousand and mentioned six hundred thousand followers. After the one counter he pushed back with another brand's offer, so he got a polite no. Audience claims never change the fee."
- **INV-105 ESCALATED:** "Neha asked for exclusivity. That's the manager's call, so the system neither agrees nor refuses. It sent her a neutral holding note and emailed the manager ESCALATION INV-105."
- **INV-106 DECLINED:** "Karan asked not to be emailed. He's on the suppression list and will never be emailed again."
- **INV-107 DECLINED:** "Simran's reply was unclear, so the system asked once to clarify. It was still unclear, so it counts as a no."
- **INV-108 NO_RESPONSE:** "Aditya never replied. He got one reminder, then was marked no-response."

**Click:** **INV-104** → **Why** panel.

**Say:** "Every decision explains itself: the rule that fired, R-09, the fee it read, twenty thousand, with the creator's exact words verified, and that the pressure was recorded but never changed the fee."

**Click:** back → **INV-105**.

**Say:** "Here's the escalation: her verbatim words, the fee situation, and the exact email the manager received. In the run page's *Do this now* box, the manager marks it handled with a note."

## 2:40 – 3:05 · The exact summary

**Show:** the *Creator outreach summary* card (status **sent**).

**Say:** "Once every invitation is confirmed or accounted for, the manager gets one email titled 'Creator outreach summary', one line per invitation, in exactly the format the brief asks for. The same text is available from the API for automated checks."

## 3:05 – 3:30 · Proof it holds: Self-test and Health

**Click:** **Self-test**.

**Say:** "This runs the whole golden suite live, right now: every broken-file case, every conversation case twice, once with recorded AI readings and once with the rules-only reader, plus the brief's exact four-line summary. The six kill criteria at the top are all green. That includes never emailing an amount above the approved max, never emailing someone who opted out, and zero creator emails for a rejected file."

**Click:** **Health**.

**Say:** "Health shows the database, the scheduler tick, inbound email, email sends against the daily limit, and AI calls and cost. Any failure shows in red, never only in a log."

## 3:30 – 3:45 · What stays human

**Say:** "Code decides every fee and every email, the AI only reads replies, and the manager judges. Exclusivity, ad usage and any new term always go to her. That's the line the system never crosses."
