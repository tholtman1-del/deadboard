# NEETS Module 14 / 2M Soldering Course — Fact-Check, Learning Resource Audit & Implementation Spec

> **Audience:** Claude (implementation handoff) and repository maintainer.
> **Scope audited:** `src/lessons/neets14.ts`, `src/lessons/track.ts`, `src/ui/lesson-ui.ts`, `src/ui/wire-ui.ts`, `src/ui/laminate-ui.ts`, `src/scenarios/soldering.ts`, `src/scenarios/builder.ts`, `src/scenarios/catalog.ts`, `src/workmanship.ts`, `src/rework.ts`, `src/coating.ts`, `src/esd.ts`, `src/terminals.ts`, `src/clinch.ts`, `src/laminate.ts`, `src/flatpack.ts`, `src/residue.ts`, `src/render/renderer.ts`, `src/spice/devicelib.ts`, `public/lessons/neets14/*.png` (all 17 figures), `examples/mods/board-notes/mod.json`, and `test/soldering.test.ts`.
> **Primary sources cross-checked:**
> - **T.O. 00-25-259 / NAVAIR 01-1A-23 / NAVSEA SE004-AK-TRS-010/2M** (Rev 4, Oct 2013 — verified directly against `ideas/manuals/12 April_TO 00-25-259.pdf`)
> - **NAVSEA TE000-AA-MAN-010/2M** (Rev 2, Sep 2011 — verified directly against `ideas/manuals/2MMTR Certification Manual SEP2011.pdf`)
> - **NEETS Module 14** (*Introduction to Microelectronics*, NAVEDTRA 14186, Sep 1998) & **NEETS Module 4** (NAVEDTRA 14176)
> - **IPC-J-STD-001 / IPC-A-610 / IPC-7711/7721**, **ANSI/ESD S20.20**, **SAE AS22759/16**, and component datasheets (2N2219A/TO-39, 2N3904, 2N7000, Bourns 4116R-2-331).

---

## Executive Summary: Can This Be Used as a Learning Resource?

**Verdict: Strong interactive foundation — NOT yet ready as a standalone learning resource without targeted fixes.**

### What already works very well
- **High-signal hands-on practice:** 19 progressive boards with real-time thermal physics, flux wetting/residue, solder volume/fillet grading, continuous vacuum vs. wick/plunger desoldering, conformal coating ID/removal, wire-prep to-scale SVG previews (`wire-ui.ts`), and laminate surface-patch cross-sections (`laminate-ui.ts`).
- **Source-grounded rigor:** Almost every workmanship check maps to a cited rule in NEETS Module 14 or T.O. 00-25-259, with public-domain verbatim quotes preserved alongside translated summaries.
- **Honest provenance & complete i18n:** Estimates are marked in code, and Russian translation coverage passes `test/i18n.test.ts` (2,392 strings).

### Why it cannot yet stand alone as a learning resource
1. **Critical real-world safety hazards are missing or outdated:** No PPE/eyewear/fume-extraction/lead-hygiene/flammable-IPA-cooling guidance; the ESD lesson omits the **1 MΩ wrist-strap resistor explanation and electrocution warning for live high-voltage circuits**; Lesson 8 recommends **1,1,1-trichloroethane** (banned under the Montreal Protocol) and **xylene** without deprecation notes; Lessons 7 & 16 omit **multilayer PCB internal-layer hazards** when drilling for staples or excavating 75% depth.
2. **Broken/inaccurate simulation details:**
   - **ESD is completely inert on `hr-final-practical`** — neither `RN1` nor `R5` is flagged as ESD-sensitive, so a learner can pass the Final Practical ungrounded in dry air!
   - **TO-39 reference tab is rendered in the wrong quadrant** (between Emitter and Base instead of adjacent to Emitter), contradicting Lesson 17's own Q34.
   - **Final Practical omits Appendix C's Solder Cup project** (and silently drops that line from the verbatim Appendix C quote) and has **stale `BOARD_INFO` metadata** (`"Pressed, the LEDs stay dark"`, `tool:shunt`).
3. **Internal contradictions between 1998 NEETS and 2013 T.O. 00-25-259:**
   - 60/40 melting range (`361–370 °F` in Lesson 1 vs. `361–375 °F / 183–191 °C` in `rework.ts` & T.O. `05-7.1.1`).
   - Conductor nick limit (`> 10%` taught in Lesson 7 vs. `> 20%` graded by `workmanship.ts`).
   - Conformal coating solvents (xylene/TCA in Lesson 8 and Lesson 9 Q3 vs. IPA-only CAUTION in Lesson 9's own text) and Table 3-1 (1998) vs. Table 06-3 (2013).
   - Starting iron temperature jumps arbitrarily between `350 °C` (Lessons 1–8, 10–11) and `316 °C` (Lessons 9, 12–19) with no explanation.
4. **Wrong figure on Lesson 16 & procedural omissions:** `fig-3-29.png` shows a **through-the-board** cut while Lesson 16 teaches and grades a **surface patch** (which rejects through-the-board cuts); Lesson 15 skips the mandatory **re-solder before vacuum extraction** step (`T.O. 07-5.4` steps 10–22); Lesson 14 omits pre-filling/degolding solder cups (`T.O. 09-5.3`).
5. **Missing core curriculum & active pedagogy:** Missing soldering iron tip care/seasoning, lead forming & component orientation (required by Appendix C!), modern RoHS/lead-free SAC305 context (despite DEADBOARD using SAC305 on all non-course boards!), preheating/baking guidance (despite DEADBOARD having a preheater!), visual Target/Acceptable/Defect diagrams, a course glossary, and active review quizzes (current review questions have **4 duplicates** and **7+ untaught questions**).

---

## Part 1 — Complete Fact-Check Audit

Issues are ordered by priority (**P0** = safety/broken sim/contradiction, **P1** = factual/procedural inaccuracy, **P2** = figure/quote/question defect, **P3** = polish/consistency).

### P0 — Critical Safety, Broken Simulation & Major Contradictions

#### P0-1. ESD protection is completely inert on `hr-final-practical`
- **Where:** `src/scenarios/builder.ts:140-150`, `src/rework.ts:106-108`, `src/esd.ts:36-42`, `src/scenarios/soldering.ts:596-630`, `src/lessons/track.ts:45`, `test/soldering.test.ts:431-458`
- **Problem:** `hr-final-practical` starts with `bench: { grounded: false, humidity: 'low' }`, grades `esd-damage` and `esd-handling`, and tells the learner `"dry air"` and `"in an ESD-safe, orderly work area"`. However, the only two replaced parts are `RN1` (`kind: 'generic', ref: 'RN1'`, passive resistor network) and `R5` (`kind: 'resistor'`). Because `isHeatSensitive()` checks `c.kind === 'ic' || /^(Q|U|IC)\d/i.test(c.ref)`, `esdThreshold()` returns **`null`** for both `RN1` and `R5`. A student can complete the entire Final Practical ungrounded in dry air and pass with zero ESD findings.
- **Fix (choose one or combine):**
  1. **Board-level ESD handling check (matches T.O. 00-25-259 & Appendix C):** Every T.O. procedure begins with `CAUTION: DON A PROPERLY GROUNDED ESD WRIST STRAP BEFORE STARTING THIS PROCEDURE`, and Appendix C grades `[SAT/UNSAT]` for maintaining an ESD-safe work area across the entire card. Track whether any rework action (iron, extractor, decoat, install, wire, laminate) occurred on a board with ESD-sensitive components (or any lesson grading `esd-handling`) while `!grounded`, and raise `esd-handling`!
  2. **Add an actual ESD-sensitive semiconductor to `hr-final-practical`** (or replace one LED driver path with a 2N7000/2N3904 or active DIP IC), so forgetting the strap in dry air also triggers real `esd-damage`.
  3. **Add a regression test** in `test/soldering.test.ts` verifying that completing `hr-final-practical` ungrounded fails `esd-handling` (and `esd-damage` if an active part is replaced).

#### P0-2. Missing real-world bench safety warnings (PPE, fumes, lead, flammable IPA, ESD electrocution, multilayer PCBs)
- **Where:** `src/lessons/neets14.ts` (Lessons 1, 3, 7, 8, 10, 12, 16)
- **Problems:**
  - **ESD Wrist Strap Electrical Safety (Lesson 10, `hr-esd`, lines 297–325):** The `original` quote mentions `"a series resistance of 1 megohm"` (line 316), but `points` and `numbers` never explain **why the 1 MΩ resistor exists** (limits fault current to < 0.25 mA at 240 VAC to protect the technician from fatal shock, and limits peak discharge current to protect devices) and **never warn NEVER to wear a wrist strap when working on energized high-voltage / mains circuits**. Also `original` skips NEETS 14 pp. 3-40–3-41 precautions #2, #3, #5, #7–#10 (power off before servicing, ground soldering iron tips, keep poly bags/styrofoam/untreated plastics off the bench, use conductive work mat).
  - **PPE & Fumes (Lessons 1, 3, 8, 12, 16):** Every T.O. 00-25-259 procedure begins with `WARNING: USE APPROVED SAFETY EYEWEAR` (molten solder splatter, flying clipped lead ends, IPA splash, rotary/ball-mill fiberglass dust). Rosin (colophony) flux fumes are a documented respiratory sensitizer requiring fume extraction. Thermal wire stripping of ETFE/PTFE/fluoropolymer insulation (M22759/16-22 in Lesson 12!) releases toxic fluoropolymer fumes (**polymer fume fever**) requiring local exhaust ventilation.
  - **Lead Hygiene (Lesson 1):** Handling Sn63Pb37 / Sn60Pb40 requires washing hands afterwards, no food/drink at the bench, and proper HAZMAT disposal of dross/wick/wipes.
  - **Flammable Alcohol on Hot Joints (Lesson 3, `hr-clean-inspect`):** 99.5% ethanol and IPA are flammable. T.O. `07-5.4` step 21 and `09-5.3` step 26 explicitly require: **`Allow the solder joints to cool completely before cleaning.`** (Also prevents thermal shock to ceramic parts and avoids white flux residue precipitation!)
  - **Multilayer PCB Hazard (Lesson 7 `hr-conductor-repair` & Lesson 16 `hr-laminate`):** Drilling through-holes for a clinched staple (Lesson 7) or excavating 75% of laminate thickness (Lesson 16) on a **multilayer PCB** can sever internal traces or short internal power/ground planes. Both lessons MUST state that these procedures apply to single-/double-sided boards or areas verified clear of internal conductors (per X-ray/artwork/drawing).
- **Fix:** Add concise safety callouts to the relevant lessons AND add a brief **Safety & Bench Setup** orientation card/lesson at the front of the course (see Part 2).

#### P0-3. Banned/hazardous 1998 solvents (1,1,1-trichloroethane & xylene) taught without warning & contradicting Lesson 9
- **Where:** `src/lessons/neets14.ts:273` (`hr-conformal-coating`), `src/lessons/neets14.ts:400, 405, 407` (`hr-coating-id`), `src/coating.ts:39-46`
- **Problem:**
  - Lesson 8 `numbers` (line 273) prints `Solvents for thin acrylic: isopropyl alcohol, xylene, trichloroethane`. **1,1,1-trichloroethane** is an ozone-depleting substance phased out/banned globally under the Montreal Protocol (1996), and xylene is a toxic/flammable aromatic solvent.
  - Lesson 9 `original` (line 400, quoting 2013 T.O. `06-5.2`) prints: `CAUTION: Unless directed by other maintenance actions, the solubility test and solvent use shall be limited to isopropyl alcohol.`
  - Yet **7 lines later in Lesson 9** (line 407), Q3 asks `"What chemicals are used to remove protective material?"` and answers `"Solvents or xylene and trichloroethane."` — directly contradicting its own CAUTION!
  - Furthermore, `src/coating.ts` implements 1998 NEETS `Table 3-1` instead of 2013 T.O. `Table 06-3` (p. 006 00-14). Key differences in **T.O. `Table 06-3` (2013)**:
    - Solvent column is **Isopropyl Alcohol only** (Acrylic `1*`; removed for Polyurethane and Varnish).
    - **Parylene (XY):** `#1 Manual dental tools / ball mill in pin vise`, `#2 Cutting and peeling` (**Thermal parting tool is NO LONGER listed for Parylene**).
    - **Epoxy (ER):** `#1* Hot Air Jet`, `#2* Thermal Parting Tool`, `#3b Manual dental/ball mill (thin)`, `#4a&c Motorized ball mill (thick, do not grind to board)` (note: Hot Air Jet does NOT have the `thin-only` restriction in 2013 Table 06-3).
    - **Silicone (SR):** `#1* Cutting and peeling`, `#2b Manual dental/ball mill (thin)`, `#3c Rotary bristle brush (do not grind to board)`.
    - **Polyurethane (UR):** `#1* Hot Air Jet`, `#2* Thermal Parting Tool`, `#3b Manual dental/ball mill (thin)`, `#4a&c Motorized ball mill (thick, do not grind to board)`.
- **Fix:**
  1. In Lesson 8 `numbers`, replace `isopropyl alcohol, xylene, trichloroethane` with `isopropyl alcohol (2013 T.O.; 1998 NEETS also listed xylene and trichloroethane, now phased out/restricted)`.
  2. In Lesson 9, replace or annotate Q3 (don't leave an unflagged `trichloroethane` answer inside a 2013 T.O. lesson!).
  3. Either update `src/coating.ts` to T.O. 2013 `Table 06-3` (preferred for accuracy and consistency with Lesson 9's 2013 `Figure 06-1`!) OR keep NEETS `Table 3-1` explicitly labelled `(NEETS 14, 1998)` with a clear callout noting the 2013 T.O. `Table 06-3` updates (IPA-only solvent; Parylene mechanical instead of thermal parting).
  4. In Lesson 8 `points` line 265, explicitly include **acrylic** in the parenthetical list (`acrylic, epoxy, parylene, silicone, polyurethane, varnish`) so it matches Table 3-1 and Lesson 9's `AR/ER/SR/UR/XY`.

#### P0-4. Missing temperature unit (`500°` without `°F`) in Table 3-1 footnote F
- **Where:** `src/ui/lesson-ui.ts:58`, `src/coating.ts:37`, `src/i18n/ru.ts`
- **Problem:** Footnote F prints `about 500° at the tip.` without specifying Fahrenheit (`500 °F (260 °C)`). In a course that otherwise prints `°F (°C)` everywhere and is localized into Russian (metric), bare `500°` is dangerously ambiguous (500 °C would destroy FR-4).
- **Fix:** Change to `about 500 °F (260 °C) at the tip.` (and update Russian translation).

---

### P1 — Technical Contradictions, Procedural Gaps & Simulation/Geometry Bugs

#### P1-1. Sn60/Pb40 melting range wrong in Lesson 1 and contradicts `src/rework.ts`
- **Where:** `src/lessons/neets14.ts:72-73` vs. `src/rework.ts:12-20`
- **Problem:** Lesson 1 `numbers` lists:
  - `60/40 (plastic range): 361–370 °F (183–188 °C)` (1998 NEETS typo)
  - `70/30: ≈ 380 °F (193 °C)` (implies single melt temp; actually plastic range `361–380 °F / 183–193 °C`)
  Meanwhile, the actual Sn-Pb binary phase diagram, **T.O. 00-25-259 para. `05-7.1.1`** (`361-375°F [183-191°C]`, `14 °F Plastic State`), and `src/rework.ts:20` (`SN60: { solidus: 183, liquidus: 191 }`) all give **361–375 °F (183–191 °C)**.
- **Fix:** Update Lesson 1 `numbers` to `361–375 °F (183–191 °C) (T.O. 05-7.1.1; NEETS 1998 printed 370 °F)` and `70/30 (plastic range): 361–380 °F (183–193 °C)`. Add a short note in `points` bridging to modern **lead-free SAC305 (217–220 °C / 423–428 °F)** used on DEADBOARD's other boards.

#### P1-2. Conductor nick limit contradicts the inspector (`> 10%` taught vs. `> 20%` graded)
- **Where:** `src/lessons/neets14.ts:237, 242`, `src/scenarios/soldering.ts:272` vs. `src/workmanship.ts:59, 82` (`NICK_LIMIT = 0.2`)
- **Problem:** Lesson 7 (`hr-conductor-repair`) `points`, `numbers`, and board hint all tell the learner that a nick `> 1/10 (10%)` of cross-section must be repaired, with zero mention of the 20% rule. Yet `workmanship.ts` grades `> 20%` (T.O. `12-6.1`), and only mentions the discrepancy *after* a failure in the debrief rule text.
- **Fix:** Update Lesson 7 `points`, `numbers`, and hint to say explicitly: `> 20 % of the cross-section (T.O. 12-6.1, graded here; NEETS 1998 said > 10 %)`. Also add T.O. `12-6.3` clinched-staple rules to Lesson 7 `points`/`numbers`: wire diameter `50–80%` of trace width, clinch length `≥ 2×` trace width, clinch **away** from the break, and insulation sleeving if crossing other conductors/leads.

#### P1-3. Tip temperature vs. joint temperature confusion & inconsistent starting stations (`350 °C` vs. `316 °C`)
- **Where:** `src/lessons/track.ts:27-45`, `src/lessons/neets14.ts:99, 104, 116`, `src/ui/lesson-ui.ts:118`
- **Problem:**
  1. Lessons 1–8 and 10–11 start the soldering station at `350 °C (662 °F)`, while Lessons 9 and 12–19 start at `316 °C (600 °F)` — all on Sn63Pb37 boards, with no explanation.
  2. Lesson 2 (`hr-heat-time`) conflates **joint temperature** (`≈ 550 °F / 288 °C` from NEETS p. 3-23) with a mandatory minimum (`"if the pour joint stays below 288 °C, the station needs more heat"`). In reality, Sn63Pb37 melts at `183 °C` and wets cleanly at `220–260 °C` joint temp; `288 °C` is the *upper efficient* joint temp, NOT a minimum! Steering students to crank the iron to `400 °C (752 °F)` for a leaded ground pour teaches bad technique — **T.O. `05-5.3.4`** explicitly recommends:
     - **600 °F (316 °C)** starting tip temperature for general tin-lead soldering
     - **550 °F (288 °C)** starting tip temperature for low-thermal-mass / SMT work
     - **Preheating the CCA** (or using a larger tip) for heavy ground planes, and **cleaning the tip and joint before raising tip temperature** if melt does not occur in 2–3 seconds.
- **Fix:**
  1. Standardize the course starting station to `r316f` (`600 °F / 316 °C`, T.O. `05-5.3.4` — with Lesson 1 starting dry at `r316` or clearly noting why it's `316 °C`), verifying in `test/soldering.test.ts` that all boards reflow cleanly at `316 °C` (and on `hr-heat-time`, show how the **Preheater** — already built into DEADBOARD! — or raising tip temp to `350 °C` handles the ground pour without overheating the thin-track joint!).
  2. In Lesson 2 `points` and `numbers`, clearly distinguish **Iron tip starting temperature (`600 °F / 316 °C`, T.O. `05-5.3.4`)** from **Efficient joint temperature (`≈ 550 °F / 288 °C`, NEETS p. 3-23)** and **Solder melt (`361 °F / 183 °C`)**, and explain **preheating** + **tip size** for heavy ground pours.

#### P1-4. Missing mandatory re-solder step & cautions in Clinched Lead removal (`T.O. 07-5.4`)
- **Where:** `src/lessons/neets14.ts:515, 528` (`hr-clinched-leads`)
- **Problem:** Lesson 15 says: `wick the surface solder → turn lead 15° → straighten → clear hole with continuous vacuum`. In **T.O. 00-25-259 `07-5.4` steps 8–23** (verified directly from PDF lines 11455–11521), after straightening the lead you **MUST**:
  - **Re-solder (steps 10–22):** add fresh solder to completely fill the pad areas on both sides of the CCA (so continuous vacuum extraction has thermal mass/solder volume to clear the plated barrel cleanly!), cool, clean, and *then* run Continuous Vacuum Extraction (step 23).
  - Observe two explicit cautions (step 8):
    - `DO NOT BREAK THE SWEAT JOINT REMAINING IN THE BARREL OF A PLATED-THROUGH HOLE.`
    - `DO NOT ROTATE THE LEAD WHEN DESOLDERING DIP CLINCHED LEADS.`
- **Fix:** Add the re-fill/re-solder step and both cautions to Lesson 15 `points` and `original`. (Optionally model the refill step in `rework.ts` or keep it as a clearly explained real-world step in the brief.)

#### P1-5. Solder Cup procedure omits pre-tinning/degolding & cup pre-fill (`T.O. 09-5.3`)
- **Where:** `src/lessons/neets14.ts:479-505` (`hr-solder-cup`)
- **Problem:** Lesson 14 describes inserting a dry wire and adding solder, missing critical steps from **T.O. `09-5.3`** (PDF lines 18493–18625):
  - **No external flux in the cup** (`09-5.3` step 7 Note: `"The application of external flux could promote solder spillage and should not be used."` — flux comes only from flux-cored solder!).
  - **Double-tinning gold-plated cups** (`09-5.3` step 28: fill and wick twice to remove gold plating and prevent **gold embrittlement**).
  - **Pre-filling the cup & inserting into molten solder** (fill cup, keep iron low on back of cup, insert pre-tinned wire into molten solder to full depth, hold wire completely motionless while cooling).
  - **Melt timeout:** `09-5.3` step 22 allows **4 seconds** for solder cups (higher mass) vs. **2 seconds** on turret/hook (`08-5.7` step 16).
- **Fix:** Add these real-world procedural facts to Lesson 14 `points` and `numbers`.

#### P1-6. TO-39 metal can tab position is physically wrong in 3D renderer & builder comment
- **Where:** `src/scenarios/builder.ts:104-114`, `src/render/renderer.ts:1645-1646`, `src/lessons/neets14.ts:578, 594`
- **Problem:**
  - `builder.ts` places TO-39 pads (Y-down top view) at: Pin 1 (E) `[-2.54, 0]` (9 o'clock), Pin 2 (B) `[0, +2.54]` (6 o'clock), Pin 3 (C) `[+2.54, 0]` (3 o'clock). (Note: the comment on line 105 mistakenly says `"B up"` and `"B between them on the side of the tab"`.)
  - `renderer.ts:1646` places the reference tab at `(-3.27, +3.27)` = **7:30 o'clock (top view)** = **4:30 o'clock (bottom view)**, which sits **between Pin 1 (E) and Pin 2 (B)**!
  - Viewed from the bottom (flip X: Pin 1 E at 3 o'clock, Pin 2 B at 6 o'clock, Pin 3 C at 9 o'clock), counting **clockwise from a tab at 4:30 hits Pin 2 (Base) first**, contradicting Lesson 17's own Q34 (`"Viewed from the bottom, TO-5 pins are counted clockwise from the tab"`) and JEDEC TO-39 / 2N2219A case 205AB!
  - On a real JEDEC TO-39, the tab is adjacent to **Pin 1 (Emitter)** on the open side (`45°` away from Base = **10:30 top view** = `(-x, -y)` in Y-down, or directly aligned with Emitter at `(-r, 0)` depending on package rotation; in standard JEDEC TO-39 with leads at 90° intervals, Emitter is directly aligned with the tab at 45° to the package axes). Placing the tab at **`(-3.3 * SQRT1_2 * 1.4, -3.3 * SQRT1_2 * 1.4)`** (10:30 top view / 1:30 bottom view) puts Pin 1 (E) immediately clockwise from the tab when viewed from the bottom!
  - Also, Lesson 17 never tells the learner that on a **2N2219A (TO-39)**, **Pin 3 (Collector) is electrically connected to the metal can** — a crucial reason spacers/insulators are used to prevent short circuits!
- **Fix:**
  1. Fix the tab coordinates in `src/render/renderer.ts:1646` (`ly` negative instead of positive, rotate `-45°` accordingly) and fix the inaccurate comment in `src/scenarios/builder.ts:104-106`.
  2. Add a bullet in Lesson 17 noting that the metal can is connected to the Collector on TO-39 transistors like the 2N2219A, explaining why flush mounting over traces causes shorts.
  3. Re-render the `hr-to-package` thumbnail (`npm run thumbs`).

#### P1-7. Final Practical omits Appendix C's Solder Cup project & silently edits verbatim quote
- **Where:** `src/lessons/neets14.ts:355, 365-374`, `src/scenarios/soldering.ts:201-241, 596-630`, `docs/SIMULATION_HANDOFF.md:275`
- **Problem:** `NAVSEA TE000-AA-MAN-010/2M` Appendix C (PDF pp. C-1 to C-3, verified lines 3005–3125) has **8 projects**, including **`Install a single wire to a solder cup`** (p. C-2). Currently:
  - `neets14.ts:366-372` omits `'Install a single wire to a solder cup'` from the `original` quote block without ellipsis.
  - `hr-final-practical` only has turret `E1`, hook `E2`, and pierced tab `E3` — **no solder cup** — despite `SIMULATION_HANDOFF.md:275` stating `"Every Appendix C miniature project is now on the card"`.
- **Fix:**
  1. Restore `'Install a single wire to a solder cup'` to `neets14.ts` `original` and `points`.
  2. Add a solder cup terminal `E4` (e.g., feeding `D5` / `VBUS2` or `R5` from `E3` or `E1`) to `dipNetworkBoard(..., wired = true)` in `src/scenarios/soldering.ts`, update `hr-final-practical` task/hints/par, `examples/mods/board-notes/mod.json`, and `test/soldering.test.ts`, and re-render the `hr-final-practical` thumb.

#### P1-8. Stale `BOARD_INFO` metadata on `hr-final-practical`
- **Where:** `src/scenarios/catalog.ts:105`
- **Problem:** Currently:
  ```ts
  'hr-final-practical': { level: 5.2, symptom: tk('Pressed, the LEDs stay dark'), teaches: ['tool:extract', 'tool:shunt', 'tool:decoat', 'tool:staple'] },
  ```
  This is leftover from the earlier transistor-switch version of the Final Practical. The current board (`dipNetworkBoard`) has **no button/switch** and **no thermal shunt** (`no-shunt` is not even in `hr-final-practical`'s `grades`!).
- **Fix:** Update `symptom` to e.g. `tk('Five LEDs dark on an unidentified coated card')` and `teaches` to accurately reflect the practical's core tools (or update if a semiconductor + shunt is added per P0-1). Update `src/i18n/ru.ts`.

#### P1-9. Thermal shunt physics vs. 2N3904 datasheet mismatch
- **Where:** `src/rework.ts:59`, `src/lessons/neets14.ts:196`
- **Problem:** Lesson 5 cites the 2N3904 max storage/junction temperature (`150 °C`), yet `rework.ts` uses a single flat `partMaxTemp: 300, partMaxSeconds: 10` for all components. Consequently, soldering Q1 without a shunt (~112 °C body peak for 3 s, or even 200 °C for 8 s) never causes actual thermal damage to Q1 — it only trips the procedural `no-shunt` check.
- **Fix:** Add a lower `partMaxTemp` for discrete semiconductors/ICs (e.g. `175 °C` sustained body temperature for `isHeatSensitive()` parts — datasheet `T_J max = 150 °C`, allowing brief soldering excursion per JEDEC J-STD-020 / component lead-soldering specs of `260 °C` at `1.6 mm` from case for `10 s`, vs. body exceeding `150–175 °C`), OR clarify in Lesson 5 `numbers` the distinction between **continuous max junction/storage temp (`150 °C`)** and **brief lead-soldering rating (`260 °C` for `10 s` at `1/16 in` from case, onsemi 2N3904 datasheet)** so the numbers are 100% honest and consistent with the Thermal view!

#### P1-10. Outdated 1998 scrap-board pad scavenging & missing `2× width` lap overlap
- **Where:** `src/lessons/neets14.ts:330, 336-342` (`hr-pad-repair`)
- **Problem:**
  - Lesson 11 teaches `"a replacement pad comes from a scrap circuit board"` (1998 NEETS). Modern 2M (T.O. 00-25-259 WP 012) and IPC-7711/7721 use **manufactured adhesive-backed copper replacement circuit frames** bonded with a heated bonding tip.
  - `fig-3-25.png` explicitly shows **`A MINIMUM OF 2X WIDTH`** for the lap-solder joint onto the original conductor (matching T.O. `12-6.4`), yet Lesson 11 `points` and `numbers` never mention this overlap dimension!
  - Lesson 11 also never mentions **flat-set vs. funnel-set / roll-set eyelets** (even though the Final Practical cites `"flat-set eyelet"`!).
- **Fix:** Add a modern 2M/IPC note on replacement circuit frames, add `Lap overlap: ≥ 2× conductor width` to `numbers` and `points`, and briefly distinguish flat-set vs. funnel-set eyelets.

---

### P2 — Figure, Citation, Quote & Review-Question Defects

#### P2-1. Wrong figure in Lesson 16 (`fig-3-29.png` is through-the-board, NOT a surface patch!)
- **Where:** `src/lessons/neets14.ts:555-557`, `public/lessons/neets14/fig-3-29.png`
- **Problem:** `hr-laminate` teaches and grades a **surface patch** (75% depth; `laminate.ts:87` explicitly rejects `depth >= 1` as `"Excavated through the board: that needs a through-the-board patch, not a surface patch"`). Yet `fig-3-29.png` shows a hole cut **completely through the PCB** with conductors peeled back on both sides! Even `neets14.ts:557` quotes `figure 3-28` (`Damage not extending through the board may be repaired by patching (figure 3-28)`).
- **Fix:** Replace `fig-3-29.png` on Lesson 16 with **NEETS Figure 3-28** (surface damage repair) and/or a clean inline SVG cross-section showing T.O. `11-5.2` (75% excavation, straight walls, 50% centered undercut with rounded corners, 1× thickness bevel with no knife-edge, 5% overfill, buttercoat). If keeping `fig-3-29.png` as a secondary figure, label it explicitly as *through-the-board repair (`T.O. 11-5.3`), for burns extending completely through the laminate*.

#### P2-2. Lesson 16 fill-material contradiction & missing `11-6.2/3` criteria
- **Where:** `src/lessons/neets14.ts:544-565`, `src/workmanship.ts:68-70`
- **Problem:**
  - NEETS 14 `original` + Q33 say `epoxy and powdered fiberglass`, while T.O. `11-5.2` & `points` say `epoxy` (two-part epoxy resin; color-matched if required). Explain this evolution in `points`.
  - T.O. `11-6.2` & `11-6.3` also specify: **undercut corners must be rounded** (no sharp stress risers), **bevel must not form a knife-edge at the undercut**, and **fill voids/bubbles ≤ 20% of laminate thickness AND ≤ 5% of total fill volume** — add these to Lesson 16 `points`/`numbers`.

#### P2-3. Lesson 17 figure mismatch (`fig-3-19.png` shows multi-lead TO-5 IC with `0.270 IN.`)
- **Where:** `src/lessons/neets14.ts:580-584`, `public/lessons/neets14/fig-3-19.png`
- **Problem:** `fig-3-19.png` illustrates an 8/10-lead TO-5 IC with a `0.270 IN.` lead spread, while Lesson 17's board uses a 3-lead TO-39 transistor (`2N2219A`) with a `0.200 in (5.08 mm)` lead circle.
- **Fix:** Clarify in the caption or `numbers` that `fig-3-19` illustrates mounting styles on multi-lead TO-5 cans (`0.270 in` spread), while 3-lead TO-39 transistors use a `0.200 in (5.08 mm)` circle.

#### P2-4. Lesson 18 (`hr-flat-pack`) missing `18-6.6` extension rule & `18-5.4.3` no-reuse update
- **Where:** `src/lessons/neets14.ts:605, 615, 619`
- **Problem:**
  - T.O. `18-6.6` (PDF p. 018 00-96) requires **`The leads extend at least one lead width from the flat pack body before the start of the first bend`** (defect if less) — missing from `points`, `numbers`, and `original`.
  - Lesson 18 quotes NEETS 1998 `"If the part is to be reused, special care is taken..."` (line 615), whereas T.O. `18-5.4.3` (PDF p. 018 00-29) explicitly updates this: **`SMDS SHOULD NOT BE REUSED AFTER REMOVAL—THE HIGH TEMPERATURES IMPOSED ON THE DEVICES DURING REMOVAL LEAD TO CRACKING AND FATIGUE`**.
  - Lesson 6 quotes `"particularly important if they are gold plated"` (line 224) and Lesson 18 talks about tinning leads, but neither explains **gold embrittlement** (`AuSn4` brittle intermetallics when > 3–4% gold dissolves in Sn-Pb solder).
- **Fix:** Add the `≥ 1× lead width` pre-bend extension rule, the T.O. no-reuse note, and a 1-sentence explanation of gold-lead tinning (degolding to prevent brittle `AuSn4` joints).

#### P2-5. Review question defects: 4 duplicates and 7+ untaught questions
- **Where:** `src/lessons/neets14.ts`
- **Duplicates found:**
  1. `M14 Q32` (p. 3-37) — appears in BOTH `hr-pad-repair` (line 348) and `hr-laminate` (line 566).
  2. `M14 Q24` (p. 3-31) — appears in BOTH `hr-skipping-pattern` (line 229) and `hr-to-package` (line 592).
  3. `M14 Q27` (p. 3-31) — appears in BOTH `hr-skipping-pattern` (line 228) and `hr-flat-pack` (line 624).
  4. `M14 Q28` (p. 3-31) — appears in BOTH `hr-clean-inspect` (line 146) and `hr-flat-pack` (line 625).
- **Questions asking about content NOT taught in that lesson:**
  1. `hr-coating-id` `Q3` (line 407): answers `xylene and trichloroethane` inside an IPA-only T.O. 2013 lesson!
  2. `hr-turret` `Q6` (line 447): asks about **`Interfacial connections`** — term is never defined in Lesson 12 (or anywhere else!).
  3. `hr-hook-tab` `Q8` (line 475): asks about **`Turret, bifurcated, and hook terminals`** (`Above-the-board termination`) — neither `bifurcated` (NEETS `fig-3-8b` was skipped!) nor `above-the-board termination` is defined in Lesson 13!
  4. `hr-solder-cup` `M4 Q33` (line 503): asks about **`resistance soldering iron`** advantages — resistance soldering / resistive tweezers are never mentioned in Lesson 14!
  5. `hr-to-package` `Q25` (line 593): asks how **`imbedded TOs`** are removed — embedded TO removal is never taught in Lesson 17 `points` or `original`!
  6. `hr-conductor-repair` `Q29` (line 258), `hr-pad-repair` `Q32` (line 348), `hr-final-practical` `Q36` (line 380): general causes of board damage / accidents are never stated in those lessons' text.
- **Fix:**
  - Deduplicate `Q24`, `Q27`, `Q28`, `Q32` (keep each in its single best-fit lesson, and bring in unasked NEETS/T.O. questions such as Ch. 3 Q9, Q16, Q17, or T.O.-based self-check questions!).
  - Ensure **every** review question's concept is explicitly taught in its lesson's `points` or `original` (define *interfacial connections*, *above-the-board termination* & *bifurcated terminals* with `fig-3-8b`, *resistive tweezers* for tightly spaced solder cups per T.O. `09-5.4`, and *embedded TO removal* per NEETS p. 3-28!).

#### P2-6. `anti-wicking tweezers` appears in UI without being taught
- **Where:** `src/ui/wire-ui.ts:89` (`Tin the stripped end (anti-wicking tweezers)`)
- **Problem:** Learners see this checkbox on Lessons 12, 13, 14, and 19, yet no lesson explains what **anti-wicking tweezers** (thermal shunt grips that hold insulation/strands while tinning) do, or why solder wicking under wire insulation causes a defect (stiffens the wire at the flex point, causes strands to fracture under vibration, and bulges/chars insulation — T.O. `08-6.12`).
- **Fix:** Add a concise bullet on anti-wicking tweezers and solder wicking in Lesson 12 (`hr-turret`).

#### P2-7. Unverified SPICE device models for NEETS boards
- **Where:** `src/spice/devicelib.ts:139-153`
- **Problem:** `4116R-2-331`, `2N7000`, `2N2219A`, and `2N3904` are all marked `verified: false` (plus `FP10-5R-331` generic stand-in).
- **Fix:** Verify electrical parameters and pinouts against manufacturer PDFs (Bourns 4100R, onsemi 2N7000, onsemi 2N2219A, onsemi 2N3904), add datasheet citations, and set `verified: true` where verified.

---

### P3 — Minor Consistency & Polish Issues

1. **Out-of-order `BOARD_INFO.level` for `hr-to-package`:** `src/scenarios/catalog.ts:103` lists `level: 3.4` even though it is Lesson 17 (Lessons 8–16 are `3.6–5.0`, Lesson 18 is `4.9`). Either move `hr-to-package` earlier in the course (right after Lesson 5 `hr-thermal-shunt` or Lesson 6 `hr-skipping-pattern`, where it fits naturally!) or raise its level to match its position.
2. **Undefined `"T.O."` acronym in Lesson 1:** `src/lessons/neets14.ts:65` writes `(T.O. 05-4.2.12)` in Lesson 1 before ever explaining what "T.O." means (first defined in Lesson 9's source line). Write `(2M manual, T.O. 00-25-259 05-4.2.12)` or explain the source documents once at the top of the course.
3. **Modern terminology alias (`shotgun pattern`):** T.O. 00-25-259 (WP 002, `07-5.4`) renames NEETS's `"skipping pattern"` to **`shotgun pattern`**. Mention both terms in Lesson 6 (`hr-skipping-pattern`) so learners recognize either in real technical orders.
4. **Two-wire simultaneous soldering caution not enforced:** `hr-turret` `points` (line 424) and `original` (line 442) emphasize `"COMPLETE ALL SOLDERING BEFORE REMOVING THE SOLDERING IRON TIP"` for multiple wires on one terminal, and `SIMULATION_HANDOFF.md:35` notes this is not yet graded. Consider adding a procedural `wire-resolder` / `multi-wire-order` check (or explaining clearly why soldering wire 1, cooling, then soldering wire 2 reflows and degrades wire 1's joint).
5. **Scan typo in `fig-3-25.png`:** The original 1998 NEETS scan prints `A MINIMUM OF 2X WODTH`. Worth a parenthetical note in the caption (just like `fig-3-5` already has) or leaving untouched with the correct `2× width` in `numbers`.
6. **Lesson 10 (`hr-esd`) doesn't reinforce Lesson 5 (`thermal shunt`):** Q1 is a 2N7000 MOSFET (heat-sensitive semiconductor), yet Lesson 10's task doesn't mention thermal shunting (even as a reminder). Add a brief note or keep `no-shunt` as a visible Remark in debrief.

---

## Part 2 — Completeness Audit: Is All Necessary Information Present?

### Coverage Map vs. Official NEETS Module 14 + 2M Manuals + Modern Industry

| Topic | Authoritative Source | Status Today | Needed for Standalone Learning? | Recommended Action |
| :--- | :--- | :--- | :--- | :--- |
| **Bench Safety, PPE, Fumes, Lead Hygiene, ESD 1 MΩ & HV Warning** | NEETS 14 Ch. 2 (2-10..16), Ch. 3 (3-40..41); T.O. WP 003 | **Missing** | **Essential (P0)** | Add **Lesson 0 / Course Safety & Setup Brief** + per-lesson cautions |
| **Soldering Iron Tip Care (seasoning, sponge/brass wool, tip geometry)** | NEETS 14 Ch. 2; T.O. `03-5.4`, `05-5.3` | **Missing** | **Essential (P0)** | Add to Lesson 0 & Lesson 2 |
| **Solder Alloys (Sn63/37, Sn60/40) & Rosin Flux** | NEETS 14 (2-19..20); T.O. `05-7.1.1` | Covered (Lesson 1, needs 60/40 fix) | Essential | Fix 60/40 range (`183–191 °C`), add **Sn-Pb phase diagram SVG** |
| **Modern Context: Lead-Free SAC305 (RoHS) & J-STD-004 Flux Classes** | IPC-J-STD-001/004; DEADBOARD engine | **Missing** | **Essential (P1)** | Add concise "Modern Electronics Note" box in Lessons 1 & 2 |
| **Wetting, Heat Bridge, Dwell Time (2–3 s), Thermal Mass** | NEETS 14 (3-23..24); T.O. `05-5.3.4` | Covered (Lesson 2, needs temp fix) | Essential | Fix tip vs. joint temp; integrate **Preheater** for ground pours |
| **Preheating & Moisture Baking CCAs (prevents blowholes/measling)** | T.O. `07-5.4` steps 1 & 5, `18-5.2` | **Missing** | **High Value (P1)** | Add to Lesson 2 & Lesson 3 (connect to DEADBOARD's Preheater!) |
| **Visual Solder Defect Taxonomy (Target / Acceptable / Defect)** | T.O. `05-4.2.1`–`05-4.2.14`, `05-6.1`; IPC-A-610 | Partial (text only, 5 defects) | **Essential (P1)** | Add **Visual Defect Reference SVG chart** (wetting, dewetting, cold, disturbed, insufficient, excessive, projection, pinhole/blowhole, bridge, wicking) |
| **Cleaning (99.5% IPA/Ethanol, cool first) & Post-Rework Inspection** | NEETS 14 (3-19..25); T.O. `05-6.2` | Covered (Lesson 3) | Essential | Add cool-before-cleaning rule & measling visual |
| **Desoldering (Wick, Manual Plunger, Continuous Vacuum, No Shake/Pull)** | NEETS 14 (3-15..19); T.O. `07-5.2` | Covered (Lesson 4) | Essential | Strong; add note on unsupported vs. plated-through holes |
| **Thermal Shunts & Heat-Sensitive Semiconductors** | NEETS 14 (3-23); T.O. `07-5.4` step 4 | Covered (Lesson 5) | Essential | Clarify `150 °C` junction vs. lead-soldering spec |
| **Component Packaging, Polarity & Pin-1 Orientation** | NEETS 14 Ch. 1 (1-18..34); T.O. `07-6.10` | **Missing** (only TO-5 Q34) | **High Value (P1)** | Add compact **Component & Pin-1 Identification** reference/section (DIP notch/dot, LED/diode cathode, TO-39 tab, flat-pack index, resistor/marking orientation) |
| **Axial Lead Forming & Component Mounting** | NEETS 14 (3-20..22); T.O. `07-6.9`, `07-6.11`; **Appendix C** | **Missing** | **Essential (P1)** | Add dedicated **Lead Forming & Mounting** section (or new lesson before Clinched Leads): `≥ 2×` lead dia from body/seal, bend radius, pliers support, horizontal/vertical mounting |
| **Skipping / Shotgun Pattern & DIP Replacement** | NEETS 14 (3-26..27); T.O. `07-5.4` | Covered (Lesson 6) | Essential | Add `shotgun pattern` alias + **gold-lead degolding** explanation |
| **Conductor Repair (Nicks, Cracks, Clinched Staple)** | NEETS 14 (3-31..33); T.O. `12-6.1`, `12-6.3` | Covered (Lesson 7, nick mismatch) | Essential | Fix 10%→20%, add T.O. `12-6.3` rules + **multilayer board warning** |
| **Conformal Coating Removal, Replacement & Identification** | NEETS 14 (3-2..7); T.O. WP 006 | Covered (Lessons 8–9, contradictions) | Essential | Fix xylene/TCA, reconcile Table 3-1 vs. Table 06-3, add **UV inspection & connector masking** |
| **ESD Theory, Table 3-2, Wrist Strap & Handling** | NEETS 14 (3-38..42); ANSI/ESD S20.20 | Covered (Lesson 10, late & missing safety) | Essential | Add 1 MΩ + HV electrocution warning, missing precautions, move orientation earlier |
| **Pad Repair, Eyelets (Flat-Set vs. Funnel-Set) & Interfacial Connections** | NEETS 14 (3-7..14, 3-33..34); T.O. `12-6.2`, `12-6.4` | Partial (Lesson 11) | Essential | Add `2× width` overlap, modern adhesive circuit frames, eyelet types, define *interfacial connections* |
| **Wire Prep (Thermal Strip, Anti-Wicking Tinning) & Terminals (Turret, Hook, Tab, Cup)** | T.O. WP 008–009; NEETS 4 & 14 | Covered (Lessons 12–14) | Essential | Explain anti-wicking tweezers, solder wicking, `fig-3-8b` bifurcated terminals, cup pre-fill/degold/no-external-flux, resistive tweezers |
| **Clinched Leads (Full & Semi, Freeing & Reinstalling)** | NEETS 14 (3-9, 3-19, 3-22); T.O. `07-5.4`, `07-6.17`–`18` | Covered (Lesson 15, missing refill step) | Essential | Add mandatory re-solder step before vacuum extraction + barrel/DIP cautions |
| **Burned Laminate Repair (Surface Patch vs. Through-the-Board)** | NEETS 14 (3-36..37); T.O. `11-5.2`–`5.3`, `11-6.1`–`4` | Covered (Lesson 16, wrong figure) | Essential | Fix `fig-3-29`→`fig-3-28`/SVG, add rounded undercut/no knife-edge/void limits + **multilayer board warning** |
| **TO Metal Can Packages (Plug-in, Spacer, Gap, Embedded)** | NEETS 14 (3-27..28) | Covered (Lesson 17, wrong 3D tab) | Good | Fix 3D tab, explain live Collector case, explain embedded TO removal (Q25) |
| **Flat Packs (Gull-Wing Lap Soldering & Point-to-Point Removal)** | NEETS 14 (3-29..31); T.O. `18-5.4.3`, `18-6.6` | Covered (Lesson 18) | Good | Add `≥ 1×` lead width before bend, no-reuse note, heel/toe fillet & degolding |
| **Final Practical (Appendix C)** | Cert Manual Appendix C | Covered (Lesson 19, missing cup & dead ESD) | Essential | Add Solder Cup, fix dead ESD, fix `BOARD_INFO`, restore full quote |
| **Course Glossary & Quick Reference** | NEETS 14 Appendix I; T.O. WP 002 | **Missing** | **High Value (P1)** | Add searchable Glossary & Quick-Reference sheet accessible during boards |
| **NEETS Ch. 1 History (Vacuum tubes, Edison effect, Cordwood modules) & Ch. 2 Navy Admin (O/I/D levels, SM&R codes, NECs)** | NEETS 14 Ch. 1 & 2 | Omitted | **Not needed** for practical repair | Keep intentionally out of main track (optionally note scope in course intro: *"Covers the practical repair & workmanship chapters of NEETS 14 + T.O. 00-25-259"*). |

---

## Part 3 — Pedagogical & UX Improvements to Make It a True Learning Resource

1. **Course Orientation & Explicit Scope ("How to Use This Course"):**
   - Add a short, dismissible **Course Introduction** (or Lesson 0 card in the Course modal) explaining:
     - What the course covers (practical high-reliability soldering & board repair from NEETS 14 + 2013 T.O. 00-25-259 + Certification Manual Appendix C, plus modern RoHS/IPC context).
     - The **Safety First** checklist (eyewear, ventilation, lead hygiene, cool before IPA, ESD wrist strap 1 MΩ & never on live HV).
     - **Dual-standard badge convention:** Whenever 1998 NEETS and 2013 T.O. 00-25-259 differ, show a consistent badge/note (`NEETS 1998 → T.O. 2013`) so the learner always knows which rule is current and graded.
2. **Learning Objectives per Lesson (`objectives: string[]` on `LessonContent`):**
   - Display 2–3 concise, measurable objectives at the top of each lesson brief (*"After this lesson you can: …"*) so self-learners know what skill they are building before starting the board.
3. **Interactive Self-Check Review Questions (Active Recall):**
   - Currently `debriefHtml()` renders review questions as passive `<details>` spoilers.
   - Upgrade `LessonQuestion` to optionally include `choices?: string[]` (or self-grade "I knew it / Review again" buttons) with instant feedback and citation, while still preserving the textbook's exact Q&A text. Track quiz completion alongside board acceptance (`pcbfix_track_quiz`), or offer a "Quiz yourself" mode.
4. **Actionable "How to Fix It" Guidance in Inspection Debrief:**
   - Add an optional `fix: string` field to `Rule` in `src/workmanship.ts` so every rejected finding in `debriefHtml()` tells the learner *both* **why it failed** (the cited rule) and **how to correct it on the bench** (e.g., `overheated-joint` → *"Extract the oxidized solder with continuous vacuum (X), then resolder with fresh flux-cored solder."*).
5. **Inline Visual Diagrams (SVG) for Key Concepts Missing Figures:**
   - 5 lessons currently have no visual at all (`hr-solder-flux`, `hr-clean-inspect`, `hr-skipping-pattern`, `hr-coating-id`, `hr-final-practical`), and Lesson 16 has the wrong figure.
   - Add lightweight, theme-aware inline SVGs (following `wirePreviewSvg` / `lamPreviewSvg` style) for:
     - **Lesson 1:** Sn-Pb Binary Phase Diagram (showing 63/37 eutectic at 183 °C, 60/40 plastic zone 183–191 °C, and SAC305 reference line at 217–220 °C).
     - **Lesson 2 / 3:** Solder Joint Workmanship Visual Guide (Target concave fillet vs. Insufficient vs. Excessive convex vs. Projection/Icicle vs. Dewetted/Cold vs. Blowhole).
     - **Lesson 6:** DIP-16 Skipping / Shotgun Pattern order diagram (`2 → 4 → 1 → 3` / non-adjacent sequence).
     - **Lesson 16:** T.O. `11-5.2` Surface Patch Cross-Section (75% depth, 50% rounded undercut, 1× bevel, 5% overfill, buttercoat) replacing the mismatched `fig-3-29.png`.
6. **Always-Available Reference Sheet & Glossary Button:**
   - Add a **Reference / Glossary** tab or button inside the lesson modal (and accessible from the bench header during a course board) holding:
     - Searchable **Glossary** (~30 core terms: *wetting, dewetting, eutectic, fillet, sweat joint, measling, delamination, interfacial connection, birdcaging, anti-wicking tweezers, buttercoat, shotgun/skipping pattern, gold embrittlement, isolated pad, supported/unsupported hole, land vs. pad, potting compound*).
     - Quick-reference tables: **Solder Alloys (Sn63, Sn60, SAC305)**, **Tip Temperatures**, **T.O. Table 06-3 Coating Removal**, **Figure 06-1 Coating ID Flowchart**, and **Table 3-2 Static Voltages**.
7. **Course Ordering Refinement:**
   - Surface ESD & PPE basics in the Course Intro (before Lesson 1), keeping Lesson 10 as the hands-on MOSFET ESD lab.
   - Consider moving `hr-to-package` (currently Lesson 17, `level: 3.4`) right after Lesson 6 (`hr-skipping-pattern`) or updating its `level` to `4.9` so the difficulty curve in `BOARD_INFO` is monotonic.

---

## Part 4 — Prioritized Implementation Plan for Claude

Follow all conventions in `AGENTS.md`: universal physics/rules (never board-specific), honest provenance, complete `src/i18n/ru.ts` translations (`tk()`/`t()`), escaped strings (`esc()`), and regenerate generated artifacts via scripts rather than by hand.

### Phase 1 — P0/P1 Fact-Check & Critical Bug Fixes (Do First)
1. **Fix `src/ui/lesson-ui.ts:58` & `src/coating.ts:37`:** Add `°F (260 °C)` unit to footnote F (`about 500 °F (260 °C) at the tip`).
2. **Fix `src/lessons/neets14.ts` factual errors & contradictions:**
   - Lesson 1 (`hr-solder-flux`): Fix 60/40 range to `361–375 °F (183–191 °C) (T.O. 05-7.1.1; NEETS 1998 printed 370 °F)`; fix 70/30 to plastic range `361–380 °F (183–193 °C)`; spell out `T.O. 00-25-259` on first mention; add lead hygiene, PPE/fumes, and brief modern RoHS SAC305 + J-STD-004 flux context.
   - Lesson 2 (`hr-heat-time`): Distinguish iron tip starting temperature (`600 °F / 316 °C` general, `550 °F / 288 °C` low-mass per T.O. `05-5.3.4`) vs. efficient joint temp (`≈ 550 °F / 288 °C`); add tip care (seasoning/sponge) and preheating/tip-size guidance for ground pours instead of pushing 400 °C.
   - Lesson 3 (`hr-clean-inspect`): Add `Allow solder joints to cool completely before cleaning with flammable alcohol (T.O. 07-5.4 step 21)` + brief moisture-baking note (prevents measling/blowholes).
   - Lesson 5 (`hr-thermal-shunt`): Clarify `150 °C` continuous junction/storage max vs. brief lead-soldering limit.
   - Lesson 6 (`hr-skipping-pattern`): Note `shotgun pattern` (T.O. 2013 name) and explain gold-lead tinning (**gold embrittlement**).
   - Lesson 7 (`hr-conductor-repair`): Align nick limit to **`> 20 %` (T.O. `12-6.1`, graded here; NEETS 1998 said `> 10 %`)** in `points`, `numbers`, and `soldering.ts` hint; add T.O. `12-6.3` staple rules (`50–80%` width, `≥ 2×` trace width clinch away from break, sleeving) and **multilayer board drilling warning**.
   - Lesson 8 (`hr-conformal-coating`) & Lesson 9 (`hr-coating-id`): Deprecate `xylene` and `trichloroethane` (banned ODS; T.O. `06-5.2` limits solvents to IPA); reconcile `TABLE_3_1` vs. T.O. 2013 `Table 06-3` (especially Parylene mechanical removal); include `acrylic` in Lesson 8's first bullet; add UV inspection & connector masking; replace/annotate Lesson 9 Q3.
   - Lesson 10 (`hr-esd`): Add **1 MΩ current-limiting resistor** explanation, **NEVER wear wrist strap on energized high-voltage circuits** warning, and remaining NEETS precautions (power off, grounded iron tip, ESD mat, no poly bags/styrofoam).
   - Lesson 11 (`hr-pad-repair`): Add modern dry-film adhesive circuit frames note, **`≥ 2× conductor width` lap overlap** (matching `fig-3-25.png`), flat-set vs. funnel-set eyelets, and define *interfacial connections*.
   - Lessons 12–14 (`hr-turret`, `hr-hook-tab`, `hr-solder-cup`): Explain **anti-wicking tweezers**, solder wicking defect, ETFE thermal-strip fume ventilation, *interfacial connections*, *above-the-board termination* & *bifurcated terminals* (add `fig-3-8b.png` if extracting from NEETS 14), solder-cup pre-fill / no external flux / gold-cup double-tinning / 4 s melt / resistive tweezers (`09-5.4`).
   - Lesson 15 (`hr-clinched-leads`): Add mandatory **re-solder pads/barrel before vacuum extraction** (`T.O. 07-5.4` steps 10–22) and the two step-8 cautions (do not break barrel sweat joint; do not rotate DIP clinched leads).
   - Lesson 16 (`hr-laminate`): Replace/fix `fig-3-29.png` with surface-patch figure (`fig-3-28` or inline SVG) and label `fig-3-29` as through-the-board (`11-5.3`) if retained; note NEETS `epoxy + fiberglass powder` vs. T.O. `epoxy`; add rounded undercut corners, no knife-edge bevel, void limits (`≤ 20%` thickness, `≤ 5%` volume), and **multilayer board warning**.
   - Lesson 17 (`hr-to-package`): Clarify `fig-3-19` (`0.270 in` TO-5 IC vs. `0.200 in` TO-39 transistor), state that the **metal case is live (Collector)** on 2N2219A, and add 1 bullet on **embedded TO removal** (so Q25 is taught!).
   - Lesson 18 (`hr-flat-pack`): Add `≥ 1× lead width` pre-bend extension (`T.O. 18-6.6`) and T.O. `18-5.4.3` **no-reuse of removed SMDs** update.
   - Lesson 19 (`hr-final-practical`): Restore `'Install a single wire to a solder cup'` to `original` and `points`.
   - **Review questions cleanup:** Remove the 4 duplicates (`Q24`, `Q27`, `Q28`, `Q32`), replace/align every untaught question (`Q3`, `Q6`, `Q8`, `Q25`, `Q29`, `Q32`, `Q33`, `Q36`).
3. **Standardize station starting temperature (`src/lessons/track.ts`):** Align Lessons 1–11 with T.O. `05-5.3.4` (`r316f` / `600 °F`, and dry `r316` for Lesson 1 if supported, or document `350 °C` explicitly where intentionally used) and verify all boards in `test/soldering.test.ts`.

### Phase 2 — Simulation, Geometry & Final Practical Fixes
1. **Fix dead ESD on `hr-final-practical`:** Implement board-level ESD-safe handling enforcement when `esd-handling` is graded (or add an active ESD-sensitive part to `hr-final-practical`) + add a failing ungrounded test in `test/soldering.test.ts`.
2. **Add Solder Cup (`E4`) to `hr-final-practical`:** Complete all 8 Appendix C projects on the card (`src/scenarios/soldering.ts`, `examples/mods/board-notes/mod.json`, `test/soldering.test.ts`, `npm run thumbs`).
3. **Fix `BOARD_INFO['hr-final-practical']` & `hr-to-package` level** in `src/scenarios/catalog.ts`.
4. **Fix TO-39 tab geometry:** Correct tab placement in `src/render/renderer.ts:1645-1646` (move from `(-x, +y)` to `(-x, -y)` so Pin 1 Emitter is immediately clockwise from the tab viewed from the bottom) and fix the comment in `src/scenarios/builder.ts:104-106`. Re-render `hr-to-package` thumbnail.
5. **Verify SPICE models:** Cross-check `4116R-2-331`, `2N7000`, `2N2219A`, `2N3904` against manufacturer datasheets in `src/spice/devicelib.ts` and mark `verified: true`.

### Phase 3 — Missing Learning Content & Visual Diagrams
1. **Add inline SVG diagrams** (`src/ui/lesson-ui.ts` or new `src/ui/lesson-diagrams.ts`):
   - Sn-Pb Phase Diagram (Lesson 1, with SAC305 reference)
   - Solder Fillet Workmanship Chart: Target / Insufficient / Excessive / Projection / Dewetted-Cold / Blowhole (Lessons 2 & 3)
   - DIP-16 Skipping / Shotgun Pattern Diagram (Lesson 6)
   - Surface Patch Cross-Section Diagram matching T.O. `11-5.2` (Lesson 16)
2. **Add Lead Forming & Component Mounting coverage:** Either add a dedicated lesson (`hr-lead-forming`, covering T.O. `07-6.9`/`07-6.10`/`07-6.11` & NEETS pp. 3-20–3-22: `≥ 2×` lead dia from body/seal, bend radius, pliers support, orientation/polarity) before Clinched Leads, or integrate a structured section + visual diagram into Lessons 4 & 15.
3. **Add Course Intro / Safety Briefing & Searchable Glossary / Quick-Reference Drawer** accessible from the Course card and Lesson modal.

### Phase 4 — Active Learning UX & Verification
1. **Actionable debrief fixes:** Add `fix?: string` to `Rule` in `src/workmanship.ts` and render `"How to fix"` next to rejected rules in `debriefHtml()`.
2. **Interactive review questions:** Upgrade `<details>` questions in `lesson-ui.ts` to interactive self-check items (multiple-choice or self-assess with textbook citation reveal).
3. **Translations & regenerated artifacts (per `AGENTS.md`):**
   - Translate every new/edited `tk()`/`t()` string in `src/i18n/ru.ts` and run `npx tsx test/i18n.test.ts`.
   - If `examples/mods/board-notes/mod.json` changed: run `npm run example-mod`, then `git checkout -- examples/mods/starter-kit/boards/night-light-repair.pcbfix.json public/examples/starter-kit.zip`, then `npm run community`.
   - Run `npm run docs` if any generated docs changed.
   - Re-render changed board thumbnails with `npm run thumbs -- --only <ids> --base http://localhost:5199` (with `npx vite --port 5199` running).
   - Run full `npm test` and `npm run build` before finishing.
