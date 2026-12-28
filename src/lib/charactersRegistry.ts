export interface CharacterDef {
  id: string
  name: string
  codename: string
  role: string
  bio: string
  /** Path relative to public/ — put your .glb files inside public/models/ */
  modelPath: string
  /** Accent color for badges & lobby highlights */
  accent: string
  /** Fallback color tint when using the procedural character before a .glb is added */
  fallbackTint: string | null
  stats: {
    armor: number
    speed: number
    precision: number
  }
}

/**
 * Character roster for Arc Strike.
 * All 5 custom 3D rigged & idle-animated characters live in `public/models/`.
 */
export const CHARACTERS: CharacterDef[] = [
  {
    id: 'sam-sealey',
    name: 'Sam Sealey',
    codename: 'CIRCLE-01',
    role: 'Squad Commander',
    bio: 'Frontline tactical commander outfitted in Circle-division matte black plate carrier gear.',
    modelPath: '/models/sam-sealey.glb',
    accent: '#38bdf8',
    fallbackTint: null,
    stats: { armor: 92, speed: 84, precision: 91 },
  },
  {
    id: 'bobbilee-hartman',
    name: 'Bobbilee Hartman',
    codename: 'ARC-02',
    role: 'Tactical Recon',
    bio: 'Precision flanker and Arc division operative with high-mobility slate tactical rig.',
    modelPath: '/models/bobbilee-hartman.glb',
    accent: '#f59e0b',
    fallbackTint: '#3b4d63',
    stats: { armor: 82, speed: 94, precision: 95 },
  },
  {
    id: 'ezgi-yaltay-mandal',
    name: 'Ezgi Yaltay Mandal',
    codename: 'VANGUARD-03',
    role: 'Assault Specialist',
    bio: 'Sharp-eyed entry operator wearing arctic-white tactical armor and gold-trimmed chest rig.',
    modelPath: '/models/ezgi-yaltay-mandal.glb',
    accent: '#fbbf24',
    fallbackTint: '#6b3a2e',
    stats: { armor: 86, speed: 90, precision: 93 },
  },
  {
    id: 'tim-baker',
    name: 'Tim Baker',
    codename: 'OVERWATCH-04',
    role: 'Marksman & Comms',
    bio: 'Tactical overwatch specialist equipped with olive-drab plate carrier, comms rig, and precision optics.',
    modelPath: '/models/tim-baker.glb',
    accent: '#84cc16',
    fallbackTint: '#3f4f3c',
    stats: { armor: 88, speed: 82, precision: 97 },
  },
  {
    id: 'mike-ferrer',
    name: 'Mike Ferrer',
    codename: 'BREACH-05',
    role: 'Close Quarters',
    bio: 'High-tempo breacher in slate-blue combat fatigues and emerald-trimmed modular armor.',
    modelPath: '/models/mike-ferrer.glb',
    accent: '#39ff88',
    fallbackTint: '#2b4f45',
    stats: { armor: 90, speed: 89, precision: 88 },
  },
]

const STORAGE_KEY = 'arc-strike:selected-character'

export function loadSelectedCharacterId(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved && CHARACTERS.some((c) => c.id === saved)) return saved
  } catch {
    // ignore storage errors
  }
  return CHARACTERS[0].id
}

export function saveSelectedCharacterId(id: string) {
  try {
    localStorage.setItem(STORAGE_KEY, id)
  } catch {
    // ignore storage errors
  }
}

export function getCharacterById(id: string): CharacterDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]
}
