export type BlidSlot = 1 | 2 | 3 | 4 | 5;

export interface CharacterArchetype {
  slot: BlidSlot;
  name: string;
  archetype: string;
  voiceId: string;
  goal: string;
  structuralBlock: string;
  recovery: string;
}

export const CHARACTER_ARCHETYPES: CharacterArchetype[] = [
  {
    slot: 1,
    name: "Reign",
    archetype: "THE ACTUALLY",
    voiceId: "Daniel (Enhanced)",
    goal: "Correct one factual error and be thanked for it",
    structuralBlock: "Narrator is never wrong",
    recovery: "Reframes the correction as 'adding depth'",
  },
  {
    slot: 2,
    name: "Solstice",
    archetype: "THE HERITAGE WARRIOR",
    voiceId: "Eddy (Spanish (Mexico))",
    goal: "Establish that Linear A belongs to his people",
    structuralBlock: "GORILA attribution is always Minoan, never regional",
    recovery: "Adopts the Minoans into his heritage",
  },
  {
    slot: 3,
    name: "Meridian",
    archetype: "THE ADJACENT",
    voiceId: "Fred",
    goal: "Prove Linear A connects to one other thing",
    structuralBlock: "The connection always requires one more step",
    recovery: "Declares the missing step 'obvious'",
  },
  {
    slot: 4,
    name: "Braxxxton",
    archetype: "THE LINKEDIN",
    voiceId: "Evan (Enhanced)",
    goal: "Extract a professional takeaway from the scholarship",
    structuralBlock: "Scholarship refuses to have takeaways",
    recovery: "Reframes the block itself as the takeaway",
  },
  {
    slot: 5,
    name: "Vessel",
    archetype: "THE WELLNESS",
    voiceId: "Ava (Enhanced)",
    goal: "Bring Linear A into her healing practice",
    structuralBlock: "Signs don't have English meanings",
    recovery: "Assigns emotional resonance to the shape",
  },
];

const _encoder = new TextEncoder();

export async function computeBlid(
  archetypeSeed: string,
  episodeId: string,
  appearanceIndex: number,
): Promise<string> {
  const input = `${archetypeSeed}:${episodeId}:${appearanceIndex}`;
  const data = _encoder.encode(input);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function slotFromBlid(blid: string): BlidSlot {
  // First byte mod 5 → index 0–4; add 1 for slot 1–5.
  const firstByte = parseInt(blid.slice(0, 2), 16);
  return ((firstByte % 5) + 1) as BlidSlot;
}

export function getCharacter(slot: BlidSlot): CharacterArchetype {
  const character = CHARACTER_ARCHETYPES.find((c) => c.slot === slot);
  if (!character) throw new Error(`No character for slot ${slot}`);
  return character;
}
