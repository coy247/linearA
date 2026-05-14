# Undeciphered — YouTube Channel Design Spec

**Date:** 2026-05-13
**Branch:** feature/native-boolang
**Status:** Approved for implementation planning

---

## 1. Concept

**Channel name:** Undeciphered

**Logline:** A YouTube series teaching the undeciphered Minoan script Linear A — to adults who act like kids, using adults who clearly know better, in a format optimized for the ADHD brain, the scientist, the comedian, and anyone who refuses to stop asking why.

**Not:** kids' content, edutainment lite, sensationalized mystery-of-the-ancients clickbait.

**Is:** Chespirito-structure × Linear A corpus × Personal Voice narration × five deterministic recurring characters × citation-grade scholarship × hilariously serious tone.

The show's theme — Linear A is unreadable — is lived in the character names (also unreadable as a cultural object), the format (three visits before the menu unlocks), and the ending hook (𐙂, always silent).

---

## 2. Tone Reference Stack

| Layer | Reference |
|-------|-----------|
| Structure | Chespirito (*El Chavo del 8*, *El Chapulín Colorado*) |
| Pacing | Blues Clues (commit to the bit, pause for real) |
| Comedy register | Matteo Lane / Jessica Kirson — deadpan then suddenly unhinged |
| Narration | *Airplane!* / *Naked Gun* — flat affect while everything burns |
| Scholarship | Peer-reviewed presenter at a conference who knows the slides are funny |

Adults who act like kids. Not kids pretending to be adults, not adults dumbed down. Adults fully inside the bit.

---

## 3. Narrator

**Voice:** Ed's Voice (macOS Personal Voice, UUID 81EEC278-96B6-438A-88EB-A9C05FD5F888)
**Tone:** Recorded neutral. Flat. The normalizer. The straight man to everything.
**Role:** Every VOICE line is narration only — factual, measured, never reactive.
**Script format:** All comedy lives in [ACTION] lines, never in VOICE lines.

```
VOICE: Linear A has 8,885 signs across 1,706 inscriptions.
[ACTION: Beat. 3 seconds of silence. The number just sits there.]
VOICE: Nobody knows what any of them mean.
[ACTION: Immediate cut to title card. Upbeat lyre sting.]
```

**Generation command:**
```bash
say -v "Ed's Voice" -r 160 "text" -o segment.aiff
```

---

## 4. Character System

### 4.1 BLID Architecture

Characters are BLID-deterministic. A character cannot deviate from archetype because their behavior is derived from a hash, not from preference.

```
BLID(character) = SHA256(archetype_seed + episode_id + appearance_index)
                  → maps to Bij6 slot [1–6]
                  → slot determines: voice_id, name_generator_seed,
                    goal_proximity_rating, frustration_style, recovery_behavior
```

Slots 1–5 are the five recurring characters. Slot 6 is reserved for guest logic.

### 4.2 Chespirito Structural Rule

Every character must:
1. Have a clearly sympathetic goal (small, achievable-seeming)
2. Be blocked by a **show rule** (not personal failure, not other characters)
3. Almost succeed each appearance
4. Recover using **the same move reframed** — not a new strategy, the identical attempt with a new label

If a character achieves their goal, the scene falls flat. The goal must remain one episode away, forever.

### 4.3 The Five Characters

| Name | Archetype | Voice Engine | BLID Slot | Goal | Structural Block | Recovery |
|------|-----------|-------------|-----------|------|-----------------|----------|
| **Reign** | THE ACTUALLY | Daniel (Enhanced) | 1 | Correct one factual error, be thanked | Narrator never gets anything wrong | Reframes the correction as "adding depth" |
| **Solstice** | THE HERITAGE WARRIOR | Eddy (Spanish Mexico) | 2 | Establish that Linear A belongs to his people | GORILA attribution is always Minoan, never regional | Adopts the Minoans into his heritage |
| **Meridian** | THE ADJACENT | Fred | 3 | Prove Linear A connects to one other thing | The connection always requires one more step | Declares the missing step "obvious" |
| **Braxxxton** | THE LINKEDIN | Evan (Enhanced) | 4 | Extract a professional takeaway | Scholarship refuses to have takeaways | Reframes the block itself as the takeaway |
| **Vessel** | THE WELLNESS | Ava (Enhanced) | 5 | Bring Linear A into her healing practice | Signs don't have English meanings | Assigns emotional resonance to the shape |

**Name design principle:** Names are invented concept-words and aspirational nouns — the same energy as celebrity baby naming, but fictional. No real people. The unreadability lives in the names (Braxxxton's three X's, Reign's silent G he has to defend) the same way it lives in the script.

### 4.4 Scene Script Format (per character)

```
[ACTION: REIGN enters. He has a lanyard. Nobody asked him to have a lanyard.]

REIGN (Daniel Enhanced): "Actually, the 2020 SigLA database revised that figure. 
It's closer to 8,800 signs if you exclude the uncertain attributions."

[ACTION: Narrator does not respond. Beat. Reign adjusts lanyard.]

NARRATOR (Ed's Voice): "The figure is 8,885."

[ACTION: Reign nods slowly. He has added depth.]

REIGN: "Right. I was adding depth."
```

---

## 5. Corpus Foundation

All factual content is citation-anchored to two primary sources:

| Source | Citation | Use |
|--------|----------|-----|
| GORILA | Godart & Olivier, *Recueil des inscriptions en linéaire A*, 5 vols, 1976–1985 | Sign counts, tablet attributions, inscription corpus |
| SigLA | Salgarella et al., *Sigla for Linear A*, 2020, sigla.phis.me | Paleographic variants, working sign list (321 signs) |

Secondary: Palmer 1958, Younger 1996–present (online corpus), Hooker 1994.

**Key corpus facts used in series:**
- 8,885 total signs, 1,706 inscriptions
- Most frequent sign: 𐝫 (2,171 occurrences, ONSET position leader)
- Governor ratio: 0.9123 = CANONICAL_RATIO (matches Proto-Elamite, Indus Valley, Rongorongo, Cretan Hieroglyphic)
- FSM structure: ONSET (212 signs) → BODY (51 signs) → CODA (36 signs)
- HT (Hagia Triada) tablets are primary pedagogical corpus
- 𐙂 — always silent in the series (the thread)

---

## 6. Episode Structure

### 6.1 Single Episode Format

| Segment | Duration | Content |
|---------|----------|---------|
| Cold Open | 0:00–0:45 | One sign, one fact, no context |
| The Pile-On | 0:45–2:30 | Facts dropped without mercy. Comedy lives in delivery speed and character interruptions |
| The Tablet | 2:30–4:00 | Real inscription shown. HT series. Ed's Voice reads the signs aloud (phonetic reconstruction) |
| Scholar Layer | 4:00–5:30 | GORILA + SigLA citations appear on screen. Characters react |
| The Unexpected Countries | 5:30–6:30 | Audience metrics reveal → narrator commits to finding Linear A connection to #1 country next episode |
| The Thread | 6:30–7:00 | 𐙂 appears. Narrator says nothing. Cut. |

**Total runtime target:** 7–8 minutes per full episode.

### 6.2 Shorts Format (separate algorithm)

- Duration: 55–58 seconds (under 60s for algorithm)
- Single sign × single fact × one character reaction
- No tablet segment, no scholar layer
- Opens on sign, ends on punchline
- Pinned comment links to full episode

**Shorts are NOT clips from full episodes.** They are written separately, same two-track format, optimized for vertical frame (9:16 aspect).

### 6.3 Restaurant Funnel (3-Visit Acquisition Model)

Based on the model: first visit = free meal, second = free chicken, third = free cheesecake, fourth = permanent customer.

| Visit | YouTube equivalent | Mechanism |
|-------|--------------------|-----------|
| 1st | Watch any episode | Episode ends with: "There's something in the next three episodes. You won't know what it is until you watch three in any order." |
| 2nd | Watch a second (any order) | Pinned comment tracks the count. "You've seen 2. One more." |
| 3rd | Watch third | Pinned comment unlocks a hidden segment link — the 𐙂 episode |
| 4th+ | Subscription behavior | The unlocked content is a single-sign deep dive: 𐙂, explained as completely as the corpus allows |

**The unlock is not a gimmick.** The 𐙂 episode is genuinely the best content in the series — it earns the wait.

---

## 7. Visual Design

### 7.1 Font

**NotoSansLinearA-Regular.ttf**
Path: `/System/Library/Fonts/Supplemental/NotoSansLinearA-Regular.ttf`

Used for all on-screen Linear A sign rendering via FFmpeg drawtext.

### 7.2 Color Palette

Inspired by Minoan fresco: deep terracotta, Aegean blue, bone white, charcoal.

```
Background: #1a1008   (deep terracotta-black)
Primary text: #f5efe0  (bone)
Sign highlight: #2a6b8a (Aegean blue)
Accent: #c44b2b         (terracotta)
```

### 7.3 Video Specs

- Full episodes: 1920×1080, 30fps, H.264, AAC audio
- Shorts: 1080×1920, 30fps, H.264, AAC audio
- Audio: Ed's Voice at 22050Hz → upsampled to 44100Hz for final render
- Character voice segments: separate AIFF per segment → FFmpeg concat

---

## 8. Render Pipeline Architecture

### 8.1 File Structure

```
src/
  render-episode.ts        — Deno orchestrator
  voice-gen.ts             — say command wrapper, segment naming
  ffmpeg-compose.ts        — filter graph builder
  character-system.ts      — BLID computation, archetype lookup
  script-parser.ts         — two-track VOICE/[ACTION] → render instructions

episodes/
  ep01/
    script.md              — two-track source of truth
    voice/                 — .aiff segments
    render/                — intermediate .mp4 per segment
    ep01-final.mp4

shorts/
  ep01-short/
    script.md
    ep01-short-final.mp4
```

### 8.2 Two-Track Script Contract

```
VOICE: <flat narration — Ed's Voice>
[ACTION: <visual/audio/timing direction — FFmpeg instruction]
CHARACTER_NAME (voice label): <character line>
[ACTION: <character staging direction>]
```

Parser reads two-track → generates:
- Voice segment list with voice labels
- FFmpeg instruction list with timings
- Assembly order

### 8.3 Voice Generation

```bash
# Narrator
say -v "Ed's Voice" -r 160 "text" -o voice/narrator_001.aiff

# Characters
say -v "Daniel (Enhanced)" -r 155 "text" -o voice/pilot_001.aiff
say -v "Eddy (Spanish (Mexico))" -r 150 "text" -o voice/true_001.aiff
say -v "Fred" -r 145 "text" -o voice/moonunit_001.aiff
say -v "Evan (Enhanced)" -r 160 "text" -o voice/jaxon_001.aiff
say -v "Ava (Enhanced)" -r 150 "text" -o voice/apple_001.aiff
```

### 8.4 FFmpeg Assembly

Core filter operations:
- `drawtext` with NotoSansLinearA for sign rendering
- `color` source for background frames
- `xfade` for segment transitions (fade, 0.3s)
- `concat` for final assembly
- `overlay` for sign + text + audio sync

---

## 9. Music

### 9.1 Baseline (operational now)

**Epidemic Sound Creator plan** — royalty-free, YouTube monetization-safe, sync license included.
Selection criteria: no earworm-annoying hooks; Mediterranean-adjacent instrumental; must not overpower Ed's Voice in mix.

### 9.2 Authentic Layer (pursue after Episode 2)

**Michael Levy** — ancientlyre.com/music-licensing
Kithara reconstructions, authentic Aegean bronze-age tunings, has worked with academic institutions.
Contact for per-episode sync license on lyre tracks.

### 9.3 Mix Rule

Voice is always primary. Music sits at -18dB under narration. Character voices at -3dB under narrator.

---

## 10. Channel Metadata

**Channel name:** Undeciphered
**Handle:** @undecipheredLA (verify availability before launch)
**Description:**
> Linear A. 8,885 signs. Nobody knows what they say. Let's go.

**Channel trailer script:** Same as Episode 1 cold open, cut to 58 seconds, with channel name reveal at end.

**Upload cadence:** One full episode + one Short per week. Short publishes 48 hours before full episode as pre-signal.

**Pinned comment template (Episode 1):**
> First time here? There are three episodes. Watch any three. Something unlocks. This is 1. → [playlist link]

---

## 11. Audience Dual-Track

The show must survive two audience tests simultaneously:

| Audience | Test | Pass condition |
|----------|------|----------------|
| General YouTube (ADHD-optimized) | Would someone who knows nothing about linguistics watch the next one? | Yes, because the characters and the punchlines are universal |
| Scientist/Anthropologist | Would a Linear A scholar find any factual error or cultural disrespect? | No — citations are primary sources, speculation is labeled speculation, Minoan culture is never sensationalized |

Every episode is reviewed against both tests before production begins.

---

## 12. Cultural Responsibility

Linear A is not a puzzle. It is the written record of a civilization.

**Commitments:**
- Phonetic reconstructions are labeled as reconstructions, not readings
- No claim that Linear A "means" specific things (it doesn't — it's undeciphered)
- Minoan culture presented from material evidence (frescoes, tablets, architecture) not mythology
- The governor ratio / universal grammar finding is presented as a structural observation, not a decipherment claim
- SigLA and GORILA are cited on screen for every specific claim
- The show does not sensationalize: no "secret code," no "hidden message," no "could this be Atlantis"

The language speaks for itself. That is the show.

---

## 13. Out of Scope (this spec)

- Native booLang conversion (separate plan: `docs/superpowers/plans/2026-05-05-native-boolang.md`)
- Live streaming
- Merchandise
- Patreon / community tier
- Decipherment claims
