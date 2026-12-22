import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import * as smogonCalc from '@smogon/calc'
import { ChevronDown, Swords } from 'lucide-react'
import { getBundledForms } from '../lib/pokemonTypes'
import { teamName } from '../lib/teamPresentation'
import type {
  BaseStats,
  DefaultSet,
  Draftable,
  LeagueSnapshot,
  Move,
  Team,
  User,
} from '../lib/types'
import { PokemonImage } from './Catalog'
import { MovePanel } from './PokemonDetails'
import { TypePills } from './PokemonParts'
import { toShowdownSpeciesName } from './TeamSummaryModal'

export interface MatchupsProps {
  snapshot: LeagueSnapshot
  catalog: Draftable[]
  userId: number
  users?: User[]
  initialTeamAId?: number | null
  initialTeamBId?: number | null
}

export type StatKey = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe'
export type StatBlock = Record<StatKey, number>
export type SideKey = 'a' | 'b'

export interface FormeOption {
  label: string
  calcName: string
  types: string[]
  abilities: string[]
  stats: StatBlock
  imageItem: { name: string; dex?: number | null; image_url: string | null }
}

export interface MatchupMon {
  pickId: number
  draftableId: number
  name: string
  cost: number
  calcName: string
  dex: number | null
  image_url: string | null
  types: string[]
  abilities: string[]
  stats: StatBlock
  moves: string[]
  learnset: Move[]
  formes: FormeOption[]
  /** Usage-based Reg M-C set with its resolved forme, or null when none was found. */
  defaultSet: (DefaultSet & { formeIdx: number }) | null
}

export interface MonConfig {
  formeIdx: number
  sps: StatBlock
  nature: string
  ability: string
  item: string
  moves: [string, string, string, string]
  activeSetSlot: number
  /** Manual stat stages (-6..+6) applied on top of automatic boosts. */
  stages?: Partial<Record<Exclude<StatKey, 'hp'>, number>>
}

export interface SavedSet {
  label: string
  formeIdx: number
  sps: StatBlock
  nature: string
  ability: string
  item: string
  moves: [string, string, string, string]
}

export interface SideEffectsState {
  isTailwind: boolean
  isReflect: boolean
  isLightScreen: boolean
  isAuroraVeil: boolean
  isHelpingHand: boolean
  singleTarget: boolean
  isFriendGuard: boolean
  isSteelySpirit: boolean
  commander: boolean
  isSeeded: boolean
  isSR: boolean
  spikes: number
  isSaltCured: boolean
  ingrain: boolean
  curse: boolean
  binding: boolean
  isCharge: boolean
  aquaRing: boolean
}

export interface FieldEffectsState {
  weather: '' | 'Sun' | 'Rain' | 'Sand' | 'Snow'
  terrain: '' | 'Electric' | 'Grassy' | 'Misty' | 'Psychic'
  isFairyAura: boolean
  sides: {
    a: SideEffectsState
    b: SideEffectsState
  }
}

export const NATURES_LIST: {
  name: string
  label: string
  plus: StatKey | null
  minus: StatKey | null
}[] = [
  { name: 'Hardy', label: 'Hardy (Neutral)', plus: null, minus: null },
  { name: 'Adamant', label: 'Adamant (+Atk, -SpA)', plus: 'atk', minus: 'spa' },
  { name: 'Jolly', label: 'Jolly (+Spe, -SpA)', plus: 'spe', minus: 'spa' },
  { name: 'Modest', label: 'Modest (+SpA, -Atk)', plus: 'spa', minus: 'atk' },
  { name: 'Timid', label: 'Timid (+Spe, -Atk)', plus: 'spe', minus: 'atk' },
  { name: 'Bold', label: 'Bold (+Def, -Atk)', plus: 'def', minus: 'atk' },
  { name: 'Impish', label: 'Impish (+Def, -SpA)', plus: 'def', minus: 'spa' },
  { name: 'Calm', label: 'Calm (+SpD, -Atk)', plus: 'spd', minus: 'atk' },
  { name: 'Careful', label: 'Careful (+SpD, -SpA)', plus: 'spd', minus: 'spa' },
  { name: 'Brave', label: 'Brave (+Atk, -Spe)', plus: 'atk', minus: 'spe' },
  { name: 'Quiet', label: 'Quiet (+SpA, -Spe)', plus: 'spa', minus: 'spe' },
  { name: 'Relaxed', label: 'Relaxed (+Def, -Spe)', plus: 'def', minus: 'spe' },
  { name: 'Sassy', label: 'Sassy (+SpD, -Spe)', plus: 'spd', minus: 'spe' },
  { name: 'Naive', label: 'Naive (+Spe, -SpD)', plus: 'spe', minus: 'spd' },
  { name: 'Hasty', label: 'Hasty (+Spe, -Def)', plus: 'spe', minus: 'def' },
  { name: 'Lonely', label: 'Lonely (+Atk, -Def)', plus: 'atk', minus: 'def' },
  { name: 'Naughty', label: 'Naughty (+Atk, -SpD)', plus: 'atk', minus: 'spd' },
  { name: 'Mild', label: 'Mild (+SpA, -Def)', plus: 'spa', minus: 'def' },
  { name: 'Rash', label: 'Rash (+SpA, -SpD)', plus: 'spa', minus: 'spd' },
  { name: 'Lax', label: 'Lax (+Def, -SpD)', plus: 'def', minus: 'spd' },
  { name: 'Gentle', label: 'Gentle (+SpD, -Def)', plus: 'spd', minus: 'def' },
]

export const SKILL_SWAP_ABILITIES = [
  'Adaptability',
  'Armor Tail',
  'Beads of Ruin',
  'Chlorophyll',
  'Clear Body',
  'Commander',
  'Contrary',
  'Dazzling',
  'Defiant',
  'Download',
  'Drizzle',
  'Drought',
  'Dry Skin',
  'Earth Eater',
  'Electric Surge',
  'Electromorphosis',
  'Fairy Aura',
  'Filter',
  'Flash Fire',
  'Fluffy',
  'Friend Guard',
  'Fur Coat',
  'Grassy Surge',
  'Guts',
  'Hadron Engine',
  'Heatproof',
  'Huge Power',
  'Hustle',
  'Ice Scales',
  'Intimidate',
  'Iron Fist',
  'Levitate',
  'Lightning Rod',
  'Liquid Voice',
  'Magic Bounce',
  'Magic Guard',
  "Mind's Eye",
  'Misty Surge',
  'Mold Breaker',
  'Motor Drive',
  'Multiscale',
  'Neutralizing Gas',
  'Orichalcum Pulse',
  'Overcoat',
  'Pixilate',
  'Prankster',
  'Protosynthesis',
  'Psychic Surge',
  'Punk Rock',
  'Pure Power',
  'Purifying Salt',
  'Quark Drive',
  'Rain Dish',
  'Regenerator',
  'Rough Skin',
  'Sand Force',
  'Sand Rush',
  'Sand Stream',
  'Sap Sipper',
  'Sharpness',
  'Sheer Force',
  'Shell Armor',
  'Simple',
  'Skill Link',
  'Slush Rush',
  'Snow Warning',
  'Solar Power',
  'Solid Rock',
  'Soundproof',
  'Speed Boost',
  'Stamina',
  'Steely Spirit',
  'Storm Drain',
  'Strong Jaw',
  'Sturdy',
  'Supreme Overlord',
  'Surge Surfer',
  'Swift Swim',
  'Sword of Ruin',
  'Tablets of Ruin',
  'Technician',
  'Teraform Zero',
  'Thermal Exchange',
  'Thick Fat',
  'Tinted Lens',
  'Tough Claws',
  'Transistor',
  'Unaware',
  'Unburden',
  'Unseen Fist',
  'Vessel of Ruin',
  'Volt Absorb',
  'Water Absorb',
  'Water Bubble',
  'Weak Armor',
  'Well-Baked Body',
  'Wind Rider',
  'Wonder Guard',
]

export const ABILITY_WEATHER_MAP: Record<string, FieldEffectsState['weather']> = {
  Drizzle: 'Rain',
  'Primordial Sea': 'Rain',
  Drought: 'Sun',
  'Orichalcum Pulse': 'Sun',
  'Desolate Land': 'Sun',
  'Mega Sol': 'Sun',
  'Sand Stream': 'Sand',
  'Snow Warning': 'Snow',
  'Air Lock': '',
  'Cloud Nine': '',
  'Delta Stream': '',
  'Teraform Zero': '',
}

export const ABILITY_TERRAIN_MAP: Record<string, FieldEffectsState['terrain']> = {
  'Electric Surge': 'Electric',
  'Hadron Engine': 'Electric',
  'Grassy Surge': 'Grassy',
  'Misty Surge': 'Misty',
  'Psychic Surge': 'Psychic',
  'Teraform Zero': '',
}

const COMPETITIVE_PREFERRED_ABILITIES = new Set([
  'Intimidate',
  'Regenerator',
  'Prankster',
  'Protosynthesis',
  'Quark Drive',
  'Chlorophyll',
  'Swift Swim',
  'Sand Rush',
  'Slush Rush',
  'Surge Surfer',
  'Supreme Overlord',
  'Defiant',
  'Competitive',
  'Levitate',
  'Flash Fire',
  'Water Absorb',
  'Storm Drain',
  'Lightning Rod',
  'Volt Absorb',
  'Sap Sipper',
  'Earth Eater',
  'Well-Baked Body',
  'Thermal Exchange',
  'Purifying Salt',
  'Good as Gold',
  'Armor Tail',
  'Friend Guard',
  'Magic Guard',
  'Magic Bounce',
  'Multiscale',
  'Stamina',
  'Rough Skin',
  'Technician',
  'Sheer Force',
  'Tough Claws',
  'Huge Power',
  'Pure Power',
  'Adaptability',
  'Sharpness',
  'Strong Jaw',
  'Iron Fist',
  'Guts',
  'Unburden',
  'Gale Wings',
  'Liquid Voice',
  'Pixilate',
  'Aerilate',
  'Refrigerate',
  'Thick Fat',
  'Fluffy',
  'Fur Coat',
  'Ice Scales',
  'Unaware',
  'Contrary',
  'Simple',
  'Mold Breaker',
  'Unseen Fist',
  "Mind's Eye",
])

export function getDefaultAbility(abilities: string[]): string {
  if (!abilities || abilities.length === 0) return 'Overgrow'
  const fieldSetter = abilities.find(
    (a) =>
      (ABILITY_WEATHER_MAP[a] !== undefined && ABILITY_WEATHER_MAP[a] !== '') ||
      (ABILITY_TERRAIN_MAP[a] !== undefined && ABILITY_TERRAIN_MAP[a] !== '') ||
      a === 'Fairy Aura' ||
      a === 'Commander',
  )
  if (fieldSetter) return fieldSetter
  const competitive = abilities.find((a) => COMPETITIVE_PREFERRED_ABILITIES.has(a))
  return competitive || abilities[0]
}

export const POPULAR_HELD_ITEMS = [
  'Assault Vest',
  'Black Belt',
  'Black Glasses',
  'Booster Energy',
  'Charcoal',
  'Choice Band',
  'Choice Scarf',
  'Choice Specs',
  'Clear Amulet',
  'Cornerstone Mask',
  'Covert Cloak',
  'Dragon Fang',
  'Electric Seed',
  'Eviolite',
  'Expert Belt',
  'Fairy Feather',
  'Flame Orb',
  'Focus Sash',
  'Grassy Seed',
  'Hard Stone',
  'Hearthflame Mask',
  'Heavy-Duty Boots',
  'Iron Ball',
  'Leftovers',
  'Life Orb',
  'Light Clay',
  'Loaded Dice',
  'Lum Berry',
  'Magnet',
  'Mental Herb',
  'Metal Coat',
  'Miracle Seed',
  'Misty Seed',
  'Muscle Band',
  'Mystic Water',
  'Never-Melt Ice',
  'Occa Berry',
  'Passho Berry',
  'Poison Barb',
  'Power Herb',
  'Psychic Seed',
  'Punching Glove',
  'Rindo Berry',
  'Rocky Helmet',
  'Roseli Berry',
  'Safety Goggles',
  'Scope Lens',
  'Sharp Beak',
  'Shuca Berry',
  'Silk Scarf',
  'Silver Powder',
  'Sitrus Berry',
  'Soft Sand',
  'Spell Tag',
  'Throat Spray',
  'Toxic Orb',
  'Twisted Spoon',
  'Wacan Berry',
  'Wellspring Mask',
  'White Herb',
  'Wide Lens',
  'Wise Glasses',
  'Yache Berry',
]

export const OTHER_HELD_ITEMS = (() => {
  const popSet = new Set(POPULAR_HELD_ITEMS)
  const pool = smogonCalc.ITEMS[0] || smogonCalc.ITEMS[9] || []
  return pool.filter((it) => !popSet.has(it)).sort()
})()

const KNOWN_HELD_ITEMS = new Set([...POPULAR_HELD_ITEMS, ...OTHER_HELD_ITEMS])

/** Every Mega stone in the calc's Champions item data, e.g. Garchompite Z: Garchomp -> Garchomp-Mega-Z. */
const MEGA_STONES = [
  ...smogonCalc.Generations.get(0 as Parameters<typeof smogonCalc.Generations.get>[0]).items,
].flatMap((item) =>
  Object.entries(item.megaStone ?? {}).map(([base, forme]) => ({ base, forme, item: item.name })),
)

/** The calc's Mega forme for a base species, picking the X/Y/Z variant when there is one. */
function calcMegaForme(baseCalcName: string, suffix: string | undefined): string | undefined {
  return MEGA_STONES.find(
    (s) =>
      s.base === baseCalcName &&
      (suffix ? s.forme.endsWith(`-${suffix}`) : !/-[XYZ]$/.test(s.forme)),
  )?.forme
}

export const FORME_FORCED_ITEMS: Record<string, string> = {
  // Non-Mega required items aren't in the calc's data, so they are listed by hand.
  'Ogerpon-Wellspring': 'Wellspring Mask',
  'Ogerpon-Hearthflame': 'Hearthflame Mask',
  'Ogerpon-Cornerstone': 'Cornerstone Mask',
  ...Object.fromEntries(MEGA_STONES.map((s) => [s.forme, s.item])),
}

const FORCED_ITEM_SET = new Set(Object.values(FORME_FORCED_ITEMS))

export function getDefaultItemForForme(calcName: string): string {
  return FORME_FORCED_ITEMS[calcName] || ''
}

/** The item a forme should hold: its forced item, otherwise `item` unless it forces another forme. */
function itemForForme(forme: FormeOption, item: string): string {
  return getDefaultItemForForme(forme.calcName) || (FORCED_ITEM_SET.has(item) ? '' : item)
}

/** Repairs configs (e.g. from browser storage) whose item doesn't match their forme. */
export function withFormeItem(mon: MatchupMon, cfg: MonConfig): MonConfig {
  const item = itemForForme(mon.formes[cfg.formeIdx] ?? mon.formes[0], cfg.item)
  return item === cfg.item ? cfg : { ...cfg, item }
}

const NFE_SPECIES_SET = new Set([
  'Clefairy',
  'Murkrow',
  'Porygon2',
  'Dusclops',
  'Rhydon',
  'Chansey',
  'Scyther',
  'Bisharp',
  'Ursaring',
  'Stantler',
  'Electabuzz',
  'Magmar',
  'Fletchinder',
  'Haunter',
  'Kadabra',
  'Machoke',
  'Graveler',
  'Doublade',
  'Corsola-Galar',
  'Duraludon',
  'Dipplin',
])

export function createEmptySideEffects(): SideEffectsState {
  return {
    isTailwind: false,
    isReflect: false,
    isLightScreen: false,
    isAuroraVeil: false,
    isHelpingHand: false,
    singleTarget: false,
    isFriendGuard: false,
    isSteelySpirit: false,
    commander: false,
    isSeeded: false,
    isSR: false,
    spikes: 0,
    isSaltCured: false,
    ingrain: false,
    curse: false,
    binding: false,
    isCharge: false,
    aquaRing: false,
  }
}

function toStatBlock(bs: BaseStats | null | undefined): StatBlock {
  if (!bs) {
    return { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 80 }
  }
  return {
    hp: bs.hp,
    atk: bs.attack,
    def: bs.defense,
    spa: bs.special_attack,
    spd: bs.special_defense,
    spe: bs.speed,
  }
}

function uniqueAbilities(
  abilities: string[] | null | undefined,
  hidden: string | null | undefined,
) {
  const list = [...(abilities ?? []), hidden].filter((a): a is string => Boolean(a && a.trim()))
  const seen = new Set<string>()
  const out: string[] = []
  for (const a of list) {
    if (!seen.has(a)) {
      seen.add(a)
      out.push(a)
    }
  }
  return out.length > 0 ? out : ['Overgrow']
}

/** The default set's learnset moves, padded with blank slots (all blank without a set). */
function defaultSetMoves(item: Draftable): [string, string, string, string] {
  const learned = item.moves ?? []
  const chosen = (item.default_set?.moves ?? [])
    .map((m) => findLearnedMove(learned, m))
    .filter((m): m is string => Boolean(m))
  return [chosen[0] ?? '', chosen[1] ?? '', chosen[2] ?? '', chosen[3] ?? '']
}

/** Which forme the default set uses: a named Mega, a matching form, or the base. */
function defaultSetFormeIdx(item: Draftable, formes: FormeOption[], bundled: boolean): number {
  const set = item.default_set
  if (!set) return 0
  if (set.mega && !bundled) {
    const megaIdx = item.megas.findIndex((m) => m.name === set.mega)
    if (megaIdx !== -1) return megaIdx + 1
  }
  return Math.max(
    0,
    formes.findIndex((f) => f.calcName === set.species),
  )
}

export function findLearnedMove(learnset: Move[], moveName: string): string | undefined {
  const wanted = moveName.trim().toLowerCase()
  return learnset.find((m) => m.name.toLowerCase() === wanted)?.name
}

export function unlearnedMoveResult(monName: string, moveName: string): MoveCalcResult {
  const trimmed = moveName.trim()
  return {
    moveType: 'Normal',
    category: 'Status',
    minDmg: 0,
    maxDmg: 0,
    maxHP: 100,
    minPct: 0,
    maxPct: 0,
    pctText: '0%',
    koText: trimmed ? 'Not in learnset' : 'No move',
    koClass: 'wf1-ko-neutral',
    fullDesc: trimmed
      ? `${monName} can't learn "${trimmed}" in Champions.`
      : `Pick a move from ${monName}'s Champions learnset.`,
    rolls: '0',
  }
}

export function buildMatchupMon(item: Draftable, pickId: number, cost: number): MatchupMon {
  const baseAbilities = uniqueAbilities(item.abilities, item.hidden_ability)
  const baseStats = toStatBlock(item.base_stats)
  const baseTypes = item.types && item.types.length > 0 ? item.types : ['Normal']
  const baseCalcName = toShowdownSpeciesName(item)

  const bundled = getBundledForms(item)
  const formes: FormeOption[] = []

  if (bundled && bundled.length > 0) {
    for (const variant of bundled) {
      formes.push({
        label: variant.name,
        calcName: `${item.species || item.name}-${variant.name}`,
        types: variant.types.length > 0 ? variant.types : baseTypes,
        abilities: uniqueAbilities(variant.abilities, variant.hidden_ability),
        stats: toStatBlock(variant.base_stats),
        imageItem: { name: variant.name, dex: item.dex, image_url: item.image_url },
      })
    }
  } else {
    const battleForms = item.battle_forms ?? []
    formes.push({
      label:
        (item.megas ?? []).length > 0
          ? 'Base Form'
          : battleForms.length > 0
            ? item.base_forme || 'Base Form'
            : item.form || 'Base',
      calcName: baseCalcName,
      types: baseTypes,
      abilities: baseAbilities,
      stats: baseStats,
      imageItem: { name: item.name, dex: item.dex, image_url: item.image_url },
    })
    for (const mega of item.megas ?? []) {
      const megaLabel = mega.name.replace(item.species || item.name, '').trim() || 'Mega'
      // "Mega Garchomp Z" -> "Garchomp-Mega-Z"; any single-letter suffix (X, Y, Z) is kept.
      const megaSuffix = / ([A-Z])$/.exec(mega.name)?.[1]
      formes.push({
        label: megaLabel,
        calcName: mega.name.includes('Mega ')
          ? (calcMegaForme(baseCalcName, megaSuffix) ??
            `${item.species || item.name}-Mega${megaSuffix ? `-${megaSuffix}` : ''}`)
          : mega.name,
        types: mega.types && mega.types.length > 0 ? mega.types : baseTypes,
        abilities: uniqueAbilities(mega.abilities, mega.hidden_ability),
        stats: toStatBlock(mega.base_stats),
        imageItem: { name: mega.name, dex: item.dex, image_url: mega.image_url ?? item.image_url },
      })
    }
    // In-battle form changes such as Palafin-Hero use Showdown's forme names directly.
    for (const form of battleForms) {
      formes.push({
        label: form.forme,
        calcName: form.name,
        types: form.types.length > 0 ? form.types : baseTypes,
        abilities: uniqueAbilities(form.abilities, form.hidden_ability),
        stats: toStatBlock(form.base_stats),
        imageItem: { name: form.name, dex: item.dex, image_url: form.image_url ?? item.image_url },
      })
    }
  }

  return {
    pickId,
    draftableId: item.id,
    name: item.name,
    cost,
    calcName: baseCalcName,
    dex: item.dex,
    image_url: item.image_url,
    types: baseTypes,
    abilities: baseAbilities,
    stats: baseStats,
    moves: defaultSetMoves(item),
    learnset: item.moves ?? [],
    formes,
    defaultSet: item.default_set
      ? {
          ...item.default_set,
          formeIdx: defaultSetFormeIdx(item, formes, Boolean(bundled && bundled.length > 0)),
        }
      : null,
  }
}

const clampStage = (n: number) => Math.max(-6, Math.min(6, n))

const STAGE_OPTIONS = Array.from({ length: 13 }, (_, i) => 6 - i)

function StageSelect({
  value,
  onChange,
  label,
}: {
  value: number
  onChange: (v: string) => void
  label: string
}) {
  return (
    <select
      className="wf1-select"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      style={{ width: '44px', padding: '2px 0' }}
    >
      {STAGE_OPTIONS.map((n) => (
        <option key={n} value={n}>
          {n > 0 ? `+${n}` : n}
        </option>
      ))}
    </select>
  )
}

export function applyStatStage(val: number, stage: number): number {
  if (!stage) return val
  return stage > 0 ? Math.floor((val * (2 + stage)) / 2) : Math.floor((val * 2) / (2 - stage))
}

export function getHighestRawBattleStat(rawStats: Record<string, number>): Exclude<StatKey, 'hp'> {
  let best: Exclude<StatKey, 'hp'> = 'atk'
  const keys: Exclude<StatKey, 'hp'>[] = ['def', 'spa', 'spd', 'spe']
  for (const k of keys) {
    if (rawStats[k] > rawStats[best]) best = k
  }
  return best
}

export function calcChampionsRealStats(
  baseStats: StatBlock,
  sps: StatBlock,
  natureName: string,
  sideState: SideEffectsState,
  forme: FormeOption,
  cfg: MonConfig,
  oppForme: FormeOption,
  oppCfg: MonConfig,
  field: FieldEffectsState,
): StatBlock {
  const nat = NATURES_LIST.find((n) => n.name === natureName) || NATURES_LIST[0]
  const raw: StatBlock = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }
  ;(['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as StatKey[]).forEach((stat) => {
    const base = baseStats[stat]
    const sp = Number(sps[stat]) || 0
    if (stat === 'hp') {
      raw.hp = base === 1 ? 1 : base + sp + 75
    } else {
      let mult = 1
      if (nat.plus === stat && nat.minus !== stat) mult = 1.1
      else if (nat.minus === stat && nat.plus !== stat) mult = 0.9
      raw[stat] = Math.floor(mult * (base + sp + 20))
    }
  })

  const ability = cfg.ability || ''
  const item = cfg.item || ''
  const oppAbility = oppCfg.ability || ''
  const types = forme.types || []
  const calcName = forme.calcName || ''

  const boosts: Record<Exclude<StatKey, 'hp'>, number> = {
    atk: 0,
    def: 0,
    spa: 0,
    spd: 0,
    spe: 0,
  }
  if (sideState.commander) {
    ;(['atk', 'def', 'spa', 'spd', 'spe'] as Exclude<StatKey, 'hp'>[]).forEach((k) => {
      boosts[k] += 2
    })
  }
  const manualStages = cfg.stages || {}
  ;(['atk', 'def', 'spa', 'spd', 'spe'] as Exclude<StatKey, 'hp'>[]).forEach((k) => {
    boosts[k] += manualStages[k] || 0
  })
  if (
    (item === 'Electric Seed' && field.terrain === 'Electric') ||
    (item === 'Grassy Seed' && field.terrain === 'Grassy')
  ) {
    const d = ability === 'Contrary' ? -1 : ability === 'Simple' ? 2 : 1
    boosts.def = Math.max(-6, Math.min(6, boosts.def + d))
  }
  if (
    (item === 'Misty Seed' && field.terrain === 'Misty') ||
    (item === 'Psychic Seed' && field.terrain === 'Psychic')
  ) {
    const d = ability === 'Contrary' ? -1 : ability === 'Simple' ? 2 : 1
    boosts.spd = Math.max(-6, Math.min(6, boosts.spd + d))
  }
  if (oppAbility === 'Intimidate') {
    const immune =
      [
        'Clear Body',
        'White Smoke',
        'Hyper Cutter',
        'Full Metal Body',
        'Inner Focus',
        'Own Tempo',
        'Oblivious',
        'Scrappy',
      ].includes(ability) || item === 'Clear Amulet'
    if (!immune) {
      if (['Defiant', 'Contrary', 'Guard Dog'].includes(ability)) {
        boosts.atk = Math.min(6, boosts.atk + 1)
      } else if (ability === 'Simple') {
        boosts.atk = Math.max(-6, boosts.atk - 2)
      } else {
        boosts.atk = Math.max(-6, boosts.atk - 1)
      }
    }
  }
  if (ability === 'Download' && oppForme.stats) {
    if (oppForme.stats.def < oppForme.stats.spd) {
      boosts.atk = Math.min(6, boosts.atk + 1)
    } else {
      boosts.spa = Math.min(6, boosts.spa + 1)
    }
  }

  const out: StatBlock = {
    hp: raw.hp,
    atk: applyStatStage(raw.atk, clampStage(boosts.atk)),
    def: applyStatStage(raw.def, clampStage(boosts.def)),
    spa: applyStatStage(raw.spa, clampStage(boosts.spa)),
    spd: applyStatStage(raw.spd, clampStage(boosts.spd)),
    spe: applyStatStage(raw.spe, clampStage(boosts.spe)),
  }

  const qpActive =
    (ability === 'Protosynthesis' && (field.weather === 'Sun' || item === 'Booster Energy')) ||
    (ability === 'Quark Drive' && (field.terrain === 'Electric' || item === 'Booster Energy'))
  const qpStat = qpActive ? getHighestRawBattleStat(out) : null
  if (qpStat) {
    out[qpStat] =
      qpStat === 'spe' ? Math.floor(out[qpStat] * 1.5) : Math.round((out[qpStat] * 5325) / 4096)
  }

  if (ability === 'Huge Power' || ability === 'Pure Power') out.atk *= 2
  else if (ability === 'Hustle') out.atk = Math.floor(out.atk * 1.5)
  else if (ability === 'Orichalcum Pulse' && field.weather === 'Sun')
    out.atk = Math.round((out.atk * 5461) / 4096)
  if (item === 'Choice Band') out.atk = Math.floor(out.atk * 1.5)
  else if (item === 'Light Ball' && calcName.includes('Pikachu')) out.atk *= 2
  if (oppAbility === 'Tablets of Ruin' && ability !== 'Tablets of Ruin')
    out.atk = Math.floor(out.atk * 0.75)

  if (field.weather === 'Snow' && types.includes('Ice')) out.def = Math.floor(out.def * 1.5)
  if (ability === 'Fur Coat') out.def *= 2
  if (item === 'Eviolite' && NFE_SPECIES_SET.has(calcName)) out.def = Math.floor(out.def * 1.5)
  if (oppAbility === 'Sword of Ruin' && ability !== 'Sword of Ruin')
    out.def = Math.floor(out.def * 0.75)

  if (ability === 'Solar Power' && field.weather === 'Sun') out.spa = Math.floor(out.spa * 1.5)
  else if (ability === 'Hadron Engine' && field.terrain === 'Electric')
    out.spa = Math.round((out.spa * 5461) / 4096)
  if (item === 'Choice Specs') out.spa = Math.floor(out.spa * 1.5)
  else if (item === 'Light Ball' && calcName.includes('Pikachu')) out.spa *= 2
  if (oppAbility === 'Vessel of Ruin' && ability !== 'Vessel of Ruin')
    out.spa = Math.floor(out.spa * 0.75)

  if (field.weather === 'Sand' && types.includes('Rock')) out.spd = Math.floor(out.spd * 1.5)
  if (item === 'Assault Vest') out.spd = Math.floor(out.spd * 1.5)
  else if (item === 'Eviolite' && NFE_SPECIES_SET.has(calcName)) out.spd = Math.floor(out.spd * 1.5)
  if (oppAbility === 'Beads of Ruin' && ability !== 'Beads of Ruin')
    out.spd = Math.floor(out.spd * 0.75)

  if (sideState.isTailwind) out.spe *= 2
  if (
    (ability === 'Swift Swim' && field.weather === 'Rain') ||
    (ability === 'Chlorophyll' && field.weather === 'Sun') ||
    (ability === 'Sand Rush' && field.weather === 'Sand') ||
    (ability === 'Slush Rush' && field.weather === 'Snow') ||
    (ability === 'Surge Surfer' && field.terrain === 'Electric') ||
    (ability === 'Unburden' && !item)
  ) {
    out.spe *= 2
  }
  if (item === 'Choice Scarf') out.spe = Math.floor(out.spe * 1.5)
  else if (item === 'Iron Ball') out.spe = Math.floor(out.spe * 0.5)

  return out
}

const GEN9_EXCLUSIVE_CALC_ABILITIES = new Set([
  'Protosynthesis',
  'Quark Drive',
  'Orichalcum Pulse',
  'Hadron Engine',
  'Beads of Ruin',
  'Sword of Ruin',
  'Tablets of Ruin',
  'Vessel of Ruin',
  "Mind's Eye",
  'Supreme Overlord',
  'Teraform Zero',
])

function getAutoBoostedStatForCalc(
  forme: FormeOption,
  cfg: MonConfig,
  field: FieldEffectsState,
): Exclude<StatKey, 'hp'> | undefined {
  const abil = cfg.ability
  const item = cfg.item || ''
  if (
    (abil === 'Protosynthesis' && (field.weather === 'Sun' || item === 'Booster Energy')) ||
    (abil === 'Quark Drive' && (field.terrain === 'Electric' || item === 'Booster Energy'))
  ) {
    const nat = NATURES_LIST.find((n) => n.name === cfg.nature) || NATURES_LIST[0]
    const raw: Record<string, number> = {}
    ;(['atk', 'def', 'spa', 'spd', 'spe'] as StatKey[]).forEach((stat) => {
      let mult = 1
      if (nat.plus === stat && nat.minus !== stat) mult = 1.1
      else if (nat.minus === stat && nat.plus !== stat) mult = 0.9
      raw[stat] = Math.floor(mult * (forme.stats[stat] + (Number(cfg.sps[stat]) || 0) + 20))
    })
    return getHighestRawBattleStat(raw)
  }
  return undefined
}

type CalcGeneration = ReturnType<typeof smogonCalc.Generations.get>
type CalcPokemonOptions = NonNullable<ConstructorParameters<typeof smogonCalc.Pokemon>[2]>

/**
 * Builds a calc Pokémon from the league's own stats/types. The species name is only used
 * for lookup, so if the Champions dex lacks it we borrow a placeholder species and
 * override everything that matters (stats, types, display name).
 */
function makeCalcPokemon(
  gen: CalcGeneration,
  forme: FormeOption,
  cfg: MonConfig,
  side: SideEffectsState,
  field: FieldEffectsState,
  isAttacker: boolean,
): smogonCalc.Pokemon {
  const options = {
    name: forme.calcName,
    level: 50,
    ability: cfg.ability,
    abilityOn: true,
    item: cfg.item || undefined,
    boostedStat: getAutoBoostedStatForCalc(forme, cfg, field),
    alliesFainted: isAttacker && cfg.ability === 'Supreme Overlord' ? 2 : undefined,
    nature: cfg.nature,
    evs: { ...cfg.sps },
    boosts: Object.fromEntries(
      (['atk', 'def', 'spa', 'spd', 'spe'] as const).map((k) => [
        k,
        clampStage((side.commander ? 2 : 0) + (cfg.stages?.[k] || 0)),
      ]),
    ),
    overrides: { baseStats: forme.stats, types: forme.types },
  } as unknown as CalcPokemonOptions
  let pokemon: smogonCalc.Pokemon
  try {
    pokemon = new smogonCalc.Pokemon(gen, forme.calcName, options)
  } catch {
    pokemon = new smogonCalc.Pokemon(gen, 'Pikachu', options)
  }
  return forme.types.length > 0
    ? forceTypes(pokemon, forme.types.slice(0, 2) as smogonCalc.Pokemon['types'])
    : pokemon
}

/**
 * The calc deep-merges `overrides` into the species, which merges arrays index by index:
 * a single-type override ['Dragon'] over ['Dragon', 'Ground'] keeps Ground. calculate()
 * clones Pokémon (re-running that merge), so clones must get the types re-applied too.
 */
function forceTypes(pokemon: smogonCalc.Pokemon, types: smogonCalc.Pokemon['types']) {
  pokemon.types = types
  const clone = pokemon.clone.bind(pokemon)
  pokemon.clone = () => forceTypes(clone(), types)
  return pokemon
}

export interface MoveCalcResult {
  moveType: string
  category: string
  minDmg: number
  maxDmg: number
  maxHP: number
  minPct: number
  maxPct: number
  pctText: string
  koText: string
  koClass: string
  fullDesc: string
  rolls: string
}

export function runLiveShowdownCalc(
  attForme: FormeOption,
  attCfg: MonConfig,
  defForme: FormeOption,
  defCfg: MonConfig,
  moveName: string,
  attSide: SideEffectsState,
  defSide: SideEffectsState,
  fieldState: FieldEffectsState,
): MoveCalcResult {
  try {
    const gen = smogonCalc.Generations.get(0 as Parameters<typeof smogonCalc.Generations.get>[0])
    const attacker = makeCalcPokemon(gen, attForme, attCfg, attSide, fieldState, true)
    const defender = makeCalcPokemon(gen, defForme, defCfg, defSide, fieldState, false)

    const move = new smogonCalc.Move(gen, moveName || 'Tackle')

    const field = new smogonCalc.Field({
      gameType: attSide.singleTarget ? 'Singles' : 'Doubles',
      weather: fieldState.weather || undefined,
      terrain: fieldState.terrain || undefined,
      isFairyAura: fieldState.isFairyAura,
      isBeadsOfRuin: attCfg.ability === 'Beads of Ruin' || defCfg.ability === 'Beads of Ruin',
      isSwordOfRuin: attCfg.ability === 'Sword of Ruin' || defCfg.ability === 'Sword of Ruin',
      isTabletsOfRuin: attCfg.ability === 'Tablets of Ruin' || defCfg.ability === 'Tablets of Ruin',
      isVesselOfRuin: attCfg.ability === 'Vessel of Ruin' || defCfg.ability === 'Vessel of Ruin',
      attackerSide: {
        isTailwind: attSide.isTailwind,
        isHelpingHand: attSide.isHelpingHand,
        isSteelySpirit: attSide.isSteelySpirit,
        isCharge: attSide.isCharge,
      },
      defenderSide: {
        isTailwind: defSide.isTailwind,
        isReflect: defSide.isReflect,
        isLightScreen: defSide.isLightScreen,
        isAuroraVeil: defSide.isAuroraVeil,
        isFriendGuard: defSide.isFriendGuard,
        isSeeded: defSide.isSeeded,
        isSR: defSide.isSR,
        spikes: defSide.spikes,
        isSaltCured: defSide.isSaltCured,
      },
    })

    const needsGen9Pipeline =
      gen.num === 0 &&
      (Boolean(attCfg.item) ||
        Boolean(defCfg.item) ||
        GEN9_EXCLUSIVE_CALC_ABILITIES.has(attCfg.ability) ||
        GEN9_EXCLUSIVE_CALC_ABILITIES.has(defCfg.ability))
    const gen9Ref = smogonCalc.Generations.get(9)
    const calcGen = needsGen9Pipeline
      ? (Object.assign(Object.create(Object.getPrototypeOf(gen)), gen, {
          num: 9,
          species: gen9Ref.species,
        }) as ReturnType<typeof smogonCalc.Generations.get>)
      : gen

    const res = smogonCalc.calculate(calcGen, attacker, defender, move, field)
    const [minDmg, maxDmg] = res.range()
    const maxHP = defender.maxHP()
    const minPct = Math.round((minDmg / maxHP) * 1000) / 10
    const maxPct = Math.round((maxDmg / maxHP) * 1000) / 10

    const eotNotes: string[] = []
    if (defSide.ingrain) eotNotes.push('+1/16 Ingrain')
    if (defSide.aquaRing) eotNotes.push('+1/16 Aqua Ring')
    if (defSide.curse) eotNotes.push('-1/4 Curse')
    if (defSide.binding) eotNotes.push('-1/8 Binding')

    let koText = 'Status / 0 DMG'
    let koClass = 'wf1-ko-neutral'
    if (maxDmg > 0) {
      try {
        const ko = res.kochance()
        if (ko && ko.text) {
          koText = ko.text.replace('guaranteed ', '').replace('chance to ', '')
        }
      } catch {
        if (minPct >= 100) koText = 'OHKO'
        else if (maxPct >= 100) koText = 'Roll to OHKO'
        else if (minPct >= 50) koText = '2HKO'
        else if (maxPct >= 50) koText = 'Roll to 2HKO'
        else koText = `${Math.ceil(100 / maxPct)}HKO`
      }
      if (koText.includes('OHKO')) koClass = 'wf1-ko-ohko'
      else if (koText.includes('2HKO')) koClass = 'wf1-ko-2hko'
      else if (koText.includes('3HKO')) koClass = 'wf1-ko-3hko'
    }

    let fullDesc = ''
    try {
      fullDesc = res.fullDesc()
    } catch {
      fullDesc = `${attForme.calcName} ${move.name} vs. ${defForme.calcName}: ${minDmg}-${maxDmg} (${minPct} - ${maxPct}%)`
    }
    if (eotNotes.length > 0) {
      fullDesc += ` [Custom EOT: ${eotNotes.join(', ')}]`
    }

    return {
      moveType: (res.move && res.move.type) || move.type || 'Normal',
      category: (res.move && res.move.category) || move.category || 'Physical',
      minDmg,
      maxDmg,
      maxHP,
      minPct,
      maxPct,
      pctText: maxDmg === 0 ? '0%' : `${minPct} – ${maxPct}%`,
      koText,
      koClass,
      fullDesc,
      rolls: Array.isArray(res.damage) ? res.damage.join(', ') : String(res.damage),
    }
  } catch (err) {
    return {
      moveType: 'Normal',
      category: 'Status',
      minDmg: 0,
      maxDmg: 0,
      maxHP: 100,
      minPct: 0,
      maxPct: 0,
      pctText: '0%',
      koText: 'Invalid Move',
      koClass: 'wf1-ko-neutral',
      fullDesc: `Could not calculate "${moveName}": ${err instanceof Error ? err.message : String(err)}`,
      rolls: '0',
    }
  }
}

export function defaultMonConfig(mon: MatchupMon): MonConfig {
  const set = mon.defaultSet
  const formeIdx = set && mon.formes[set.formeIdx] ? set.formeIdx : 0
  const forme = mon.formes[formeIdx]
  const isPhys = forme.stats.atk >= forme.stats.spa
  // Neutral natures missing from the dropdown (e.g. Serious) behave like Hardy.
  const setNature = set?.nature
    ? (NATURES_LIST.find((n) => n.name === set.nature)?.name ?? 'Hardy')
    : null
  return {
    formeIdx,
    sps: set?.sps
      ? { ...set.sps }
      : {
          hp: 4,
          atk: isPhys ? 31 : 0,
          def: 0,
          spa: isPhys ? 0 : 31,
          spd: 0,
          spe: 31,
        },
    nature:
      setNature ??
      (forme.stats.spe >= 95 ? (isPhys ? 'Jolly' : 'Timid') : isPhys ? 'Adamant' : 'Modest'),
    ability:
      set?.ability && forme.abilities.includes(set.ability)
        ? set.ability
        : getDefaultAbility(forme.abilities),
    item: itemForForme(forme, set?.item ?? ''),
    moves: [mon.moves[0], mon.moves[1], mon.moves[2], mon.moves[3]],
    activeSetSlot: 0,
  }
}

interface StoredMatchupSets {
  configs: Record<string, MonConfig>
  sets: Record<string, SavedSet[]>
}

const STAT_KEYS: StatKey[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe']

export const matchupSetsStorageKey = (userId: number) => `draft-club:matchup-sets:live:${userId}`

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSetBody(value: unknown): value is Omit<SavedSet, 'label'> {
  if (!isRecord(value)) return false
  const { formeIdx, sps, nature, ability, item, moves } = value
  return (
    Number.isInteger(formeIdx) &&
    (formeIdx as number) >= 0 &&
    isRecord(sps) &&
    STAT_KEYS.every((k) => typeof sps[k] === 'number' && Number.isFinite(sps[k])) &&
    typeof nature === 'string' &&
    typeof ability === 'string' &&
    typeof item === 'string' &&
    Array.isArray(moves) &&
    moves.length === 4 &&
    moves.every((m) => typeof m === 'string')
  )
}

/** This user's saved Match Ups sets and edits from browser storage; bad entries are dropped. */
export function readStoredMatchupSets(userId: number): StoredMatchupSets {
  const empty: StoredMatchupSets = { configs: {}, sets: {} }
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(matchupSetsStorageKey(userId)) ?? 'null',
    )
    if (!isRecord(parsed)) return empty
    const configs: StoredMatchupSets['configs'] = {}
    const sets: StoredMatchupSets['sets'] = {}
    for (const [key, cfg] of Object.entries(isRecord(parsed.configs) ? parsed.configs : {})) {
      if (isSetBody(cfg) && Number.isInteger((cfg as Partial<MonConfig>).activeSetSlot)) {
        configs[key] = cfg as MonConfig
      }
    }
    for (const [key, list] of Object.entries(isRecord(parsed.sets) ? parsed.sets : {})) {
      if (Array.isArray(list) && list.length > 0 && list.length <= 5) {
        const valid = list.filter(
          (s): s is SavedSet => isSetBody(s) && typeof (s as Partial<SavedSet>).label === 'string',
        )
        if (valid.length === list.length) sets[key] = valid
      }
    }
    return { configs, sets }
  } catch {
    return empty
  }
}

function writeStoredMatchupSets(userId: number, data: StoredMatchupSets) {
  try {
    localStorage.setItem(matchupSetsStorageKey(userId), JSON.stringify(data))
  } catch {
    /* Browser storage may be unavailable or full. */
  }
}

function serializeSetSignature(cfg: Omit<SavedSet, 'label'> | MonConfig) {
  return JSON.stringify({
    f: cfg.formeIdx,
    s: cfg.sps,
    n: cfg.nature,
    a: cfg.ability,
    i: cfg.item || '',
    m: cfg.moves,
  })
}

export function Matchups({
  snapshot,
  catalog,
  userId,
  users = [],
  initialTeamAId = null,
  initialTeamBId = null,
}: MatchupsProps) {
  const orderedTeams = useMemo(
    () =>
      [...snapshot.teams].sort(
        (a, b) =>
          (a.draft_position ?? Number.MAX_SAFE_INTEGER) -
            (b.draft_position ?? Number.MAX_SAFE_INTEGER) || a.id - b.id,
      ),
    [snapshot.teams],
  )

  const myTeam = useMemo(
    () => orderedTeams.find((team) => team.manager_user_id === userId) ?? null,
    [orderedTeams, userId],
  )

  const resolveDefaultTeamA = () => {
    if (initialTeamAId !== null && orderedTeams.some((t) => t.id === initialTeamAId)) {
      return initialTeamAId
    }
    if (myTeam) return myTeam.id
    return orderedTeams[0]?.id ?? null
  }

  const resolveDefaultTeamB = (teamA: number | null) => {
    if (initialTeamBId !== null && orderedTeams.some((t) => t.id === initialTeamBId)) {
      return initialTeamBId
    }
    const opponent = orderedTeams.find((t) => t.id !== teamA)
    return opponent?.id ?? orderedTeams[0]?.id ?? null
  }

  const [teamAId, setTeamAId] = useState<number | null>(() => resolveDefaultTeamA())
  const [teamBId, setTeamBId] = useState<number | null>(() =>
    resolveDefaultTeamB(resolveDefaultTeamA()),
  )
  const [selA, setSelA] = useState(0)
  const [selB, setSelB] = useState(0)
  const [selectedMove, setSelectedMove] = useState<{ side: SideKey; idx: number }>({
    side: 'a',
    idx: 0,
  })
  const [movePicker, setMovePicker] = useState<{ side: SideKey; idx: number } | null>(null)
  const [effectsMenuOpen, setEffectsMenuOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState<{ a: boolean; b: boolean }>({ a: false, b: false })
  const [setNotice, setSetNotice] = useState<string>('')

  const catalogById = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog])

  const buildTeamRosterMons = (team: Team | undefined): MatchupMon[] => {
    if (!team) return []
    const picks = snapshot.rosters
      .filter((pick) => pick.team_id === team.id)
      .sort((a, b) => a.pick_number - b.pick_number)
    const mons: MatchupMon[] = []
    for (const pick of picks) {
      const item = catalogById.get(pick.draftable_id)
      if (item) {
        mons.push(buildMatchupMon(item, pick.pick_id, pick.point_cost))
      }
    }
    return mons
  }

  const teamA = orderedTeams.find((t) => t.id === teamAId) ?? orderedTeams[0]
  const teamB = orderedTeams.find((t) => t.id === teamBId) ?? orderedTeams[1] ?? orderedTeams[0]

  const monsA = useMemo(() => buildTeamRosterMons(teamA), [teamA, snapshot.rosters, catalogById])
  const monsB = useMemo(() => buildTeamRosterMons(teamB), [teamB, snapshot.rosters, catalogById])

  const fallbackMon = useMemo<MatchupMon>(() => {
    const first = catalog[0]
    if (first) return buildMatchupMon(first, -1, first.point_cost)
    return {
      pickId: -1,
      draftableId: 0,
      name: 'Pikachu',
      cost: 0,
      calcName: 'Pikachu',
      dex: 25,
      image_url: null,
      types: ['Electric'],
      abilities: ['Static', 'Lightning Rod'],
      stats: { hp: 35, atk: 55, def: 40, spa: 50, spd: 50, spe: 90 },
      moves: ['Thunderbolt', 'Volt Switch', 'Fake Out', 'Quick Attack'],
      learnset: [],
      defaultSet: null,
      formes: [
        {
          label: 'Base',
          calcName: 'Pikachu',
          types: ['Electric'],
          abilities: ['Static', 'Lightning Rod'],
          stats: { hp: 35, atk: 55, def: 40, spa: 50, spd: 50, spe: 90 },
          imageItem: { name: 'Pikachu', dex: 25, image_url: null },
        },
      ],
    }
  }, [catalog])

  const activeIdxA = monsA.length > 0 ? Math.min(selA, monsA.length - 1) : 0
  const activeIdxB = monsB.length > 0 ? Math.min(selB, monsB.length - 1) : 0

  const monA = monsA[activeIdxA] ?? fallbackMon
  const monB = monsB[activeIdxB] ?? fallbackMon

  const [monConfigs, setMonConfigs] = useState<Record<string, MonConfig>>(
    () => readStoredMatchupSets(userId).configs,
  )
  const [savedSets, setSavedSets] = useState<Record<string, SavedSet[]>>(
    () => readStoredMatchupSets(userId).sets,
  )
  // Sets and edits are remembered per user in this browser.
  const storedUserRef = useRef(userId)
  useEffect(() => {
    if (storedUserRef.current !== userId) {
      storedUserRef.current = userId
      const stored = readStoredMatchupSets(userId)
      setMonConfigs(stored.configs)
      setSavedSets(stored.sets)
      return
    }
    writeStoredMatchupSets(userId, { configs: monConfigs, sets: savedSets })
  }, [userId, monConfigs, savedSets])
  const [field, setField] = useState<FieldEffectsState>(() => ({
    weather: '',
    terrain: '',
    isFairyAura: false,
    sides: {
      a: createEmptySideEffects(),
      b: createEmptySideEffects(),
    },
  }))

  const autoTrackRef = useRef({
    lastManualWeather: '' as FieldEffectsState['weather'],
    lastAutoWeather: {
      a: '' as FieldEffectsState['weather'],
      b: '' as FieldEffectsState['weather'],
    },
    lastManualTerrain: '' as FieldEffectsState['terrain'],
    lastAutoTerrain: {
      a: '' as FieldEffectsState['terrain'],
      b: '' as FieldEffectsState['terrain'],
    },
    lastManualFairyAura: false,
    lastAutoFairyAura: { a: false, b: false },
    lastAutoCommander: { a: false, b: false },
  })

  // Not keyed by side, so a Pokémon keeps its sets on either side of the calculator.
  const getMonKey = (teamId: number | undefined, mon: MatchupMon) =>
    `${snapshot.league_id}-${teamId ?? 0}-${mon.draftableId}-${mon.pickId}`

  const keyA = getMonKey(teamA?.id, monA)
  const keyB = getMonKey(teamB?.id, monB)

  const cfgA: MonConfig = withFormeItem(monA, monConfigs[keyA] ?? defaultMonConfig(monA))
  const cfgB: MonConfig = withFormeItem(monB, monConfigs[keyB] ?? defaultMonConfig(monB))

  const setsA: SavedSet[] = savedSets[keyA] ?? [
    {
      label: 'Set 1',
      formeIdx: cfgA.formeIdx,
      sps: { ...cfgA.sps },
      nature: cfgA.nature,
      ability: cfgA.ability,
      item: cfgA.item,
      moves: [...cfgA.moves] as [string, string, string, string],
    },
  ]
  const setsB: SavedSet[] = savedSets[keyB] ?? [
    {
      label: 'Set 1',
      formeIdx: cfgB.formeIdx,
      sps: { ...cfgB.sps },
      nature: cfgB.nature,
      ability: cfgB.ability,
      item: cfgB.item,
      moves: [...cfgB.moves] as [string, string, string, string],
    },
  ]

  const formeA = monA.formes[cfgA.formeIdx] ?? monA.formes[0]
  const formeB = monB.formes[cfgB.formeIdx] ?? monB.formes[0]

  const applyAbilityEffectsToField = (
    ability: string,
    side: SideKey,
    prevField: FieldEffectsState,
  ): FieldEffectsState => {
    const otherSide: SideKey = side === 'a' ? 'b' : 'a'
    const trk = autoTrackRef.current
    const nextField: FieldEffectsState = {
      ...prevField,
      sides: {
        a: { ...prevField.sides.a },
        b: { ...prevField.sides.b },
      },
    }

    if (
      nextField.weather !== trk.lastAutoWeather.a &&
      nextField.weather !== trk.lastAutoWeather.b
    ) {
      trk.lastManualWeather = nextField.weather
      trk.lastAutoWeather[otherSide] = ''
    }
    if (ABILITY_WEATHER_MAP[ability] !== undefined) {
      const nextW = ABILITY_WEATHER_MAP[ability]
      trk.lastAutoWeather[side] = nextW
      nextField.weather = nextW
      if (nextW === '') {
        trk.lastAutoWeather[otherSide] = ''
        trk.lastManualWeather = ''
      }
    } else {
      trk.lastAutoWeather[side] = ''
      nextField.weather =
        trk.lastAutoWeather[otherSide] !== ''
          ? trk.lastAutoWeather[otherSide]
          : trk.lastManualWeather
    }

    if (
      nextField.terrain !== trk.lastAutoTerrain.a &&
      nextField.terrain !== trk.lastAutoTerrain.b
    ) {
      trk.lastManualTerrain = nextField.terrain
      trk.lastAutoTerrain[otherSide] = ''
    }
    if (ABILITY_TERRAIN_MAP[ability] !== undefined) {
      const nextT = ABILITY_TERRAIN_MAP[ability]
      trk.lastAutoTerrain[side] = nextT
      nextField.terrain = nextT
      if (nextT === '') {
        trk.lastAutoTerrain[otherSide] = ''
        trk.lastManualTerrain = ''
      }
    } else {
      trk.lastAutoTerrain[side] = ''
      nextField.terrain =
        trk.lastAutoTerrain[otherSide] !== ''
          ? trk.lastAutoTerrain[otherSide]
          : trk.lastManualTerrain
    }

    if (
      nextField.isFairyAura !== trk.lastAutoFairyAura.a &&
      nextField.isFairyAura !== trk.lastAutoFairyAura.b
    ) {
      trk.lastManualFairyAura = nextField.isFairyAura
      trk.lastAutoFairyAura[otherSide] = false
    }
    if (ability === 'Fairy Aura') {
      trk.lastAutoFairyAura[side] = true
      nextField.isFairyAura = true
    } else {
      trk.lastAutoFairyAura[side] = false
      nextField.isFairyAura = trk.lastAutoFairyAura[otherSide] || trk.lastManualFairyAura
    }

    if (ability === 'Commander') {
      trk.lastAutoCommander[side] = true
      nextField.sides[side].commander = true
    } else if (trk.lastAutoCommander[side]) {
      trk.lastAutoCommander[side] = false
      nextField.sides[side].commander = false
    }

    return nextField
  }

  useEffect(() => {
    setField((prev) => {
      const afterA = applyAbilityEffectsToField(cfgA.ability, 'a', prev)
      return applyAbilityEffectsToField(cfgB.ability, 'b', afterA)
    })
  }, [keyA, keyB])

  const updateSideConfig = (side: SideKey, updater: (prev: MonConfig) => MonConfig) => {
    const key = side === 'a' ? keyA : keyB
    const baseCfg = side === 'a' ? cfgA : cfgB
    const nextCfg = updater(baseCfg)
    setMonConfigs((prev) => ({
      ...prev,
      [key]: nextCfg,
    }))
    if (!savedSets[key]) {
      setSavedSets((prev) => ({
        ...prev,
        [key]: [
          {
            label: 'Set 1',
            formeIdx: baseCfg.formeIdx,
            sps: { ...baseCfg.sps },
            nature: baseCfg.nature,
            ability: baseCfg.ability,
            item: baseCfg.item,
            moves: [...baseCfg.moves] as [string, string, string, string],
          },
        ],
      }))
    }
    return nextCfg
  }

  const handleSelectTeam = (side: SideKey, nextTeamId: number) => {
    setMovePicker(null)
    if (side === 'a') {
      setTeamAId(nextTeamId)
      setSelA(0)
    } else {
      setTeamBId(nextTeamId)
      setSelB(0)
    }
  }

  const handleSelectMon = (side: SideKey, idx: number) => {
    const list = side === 'a' ? monsA : monsB
    const targetMon = list[idx]
    if (!targetMon) return
    const targetTeam = side === 'a' ? teamA : teamB
    const targetKey = getMonKey(targetTeam?.id, targetMon)
    const targetCfg = monConfigs[targetKey] ?? defaultMonConfig(targetMon)
    setMovePicker(null)
    if (side === 'a') setSelA(idx)
    else setSelB(idx)
    setField((prev) => applyAbilityEffectsToField(targetCfg.ability, side, prev))
  }

  const handleSetForme = (side: SideKey, fIdx: number) => {
    const mon = side === 'a' ? monA : monB
    const nextCfg = updateSideConfig(side, (prev) => {
      const nextForme = mon.formes[fIdx] ?? mon.formes[0]
      const nextAbility = nextForme.abilities.includes(prev.ability)
        ? prev.ability
        : getDefaultAbility(nextForme.abilities)
      return {
        ...prev,
        formeIdx: fIdx,
        ability: nextAbility,
        item: itemForForme(nextForme, prev.item),
      }
    })
    setField((prev) => applyAbilityEffectsToField(nextCfg.ability, side, prev))
  }

  const handleSetSp = (side: SideKey, statKey: StatKey, rawVal: string) => {
    const num = Math.max(0, Math.min(32, parseInt(rawVal, 10) || 0))
    updateSideConfig(side, (prev) => ({
      ...prev,
      sps: { ...prev.sps, [statKey]: num },
    }))
  }

  const handleSetStage = (side: SideKey, statKey: Exclude<StatKey, 'hp'>, rawVal: string) => {
    const num = clampStage(parseInt(rawVal, 10) || 0)
    updateSideConfig(side, (prev) => ({
      ...prev,
      stages: { ...prev.stages, [statKey]: num },
    }))
  }

  const handleSetNature = (side: SideKey, natName: string) => {
    updateSideConfig(side, (prev) => ({
      ...prev,
      nature: natName,
    }))
  }

  const handleSetNatureMod = (side: SideKey, statKey: StatKey, dir: 'plus' | 'minus') => {
    updateSideConfig(side, (prev) => {
      const curr = NATURES_LIST.find((n) => n.name === prev.nature) || NATURES_LIST[0]
      let nextPlus: StatKey = curr.plus || 'spe'
      let nextMinus: StatKey = curr.minus || 'spa'
      if (dir === 'plus') {
        if (curr.plus === statKey) return { ...prev, nature: 'Hardy' }
        nextPlus = statKey
        if (nextMinus === statKey) nextMinus = statKey === 'atk' ? 'spa' : 'atk'
      } else {
        if (curr.minus === statKey) return { ...prev, nature: 'Hardy' }
        nextMinus = statKey
        if (nextPlus === statKey) nextPlus = statKey === 'spe' ? 'atk' : 'spe'
      }
      const match = NATURES_LIST.find((n) => n.plus === nextPlus && n.minus === nextMinus)
      return {
        ...prev,
        nature: match ? match.name : 'Hardy',
      }
    })
  }

  const handleSetAbility = (side: SideKey, abilName: string) => {
    updateSideConfig(side, (prev) => ({
      ...prev,
      ability: abilName,
    }))
    setField((prev) => applyAbilityEffectsToField(abilName, side, prev))
  }

  const handleSetItem = (side: SideKey, itemName: string) => {
    const mon = side === 'a' ? monA : monB
    const nextCfg = updateSideConfig(side, (prev) => {
      let nextFormeIdx = prev.formeIdx
      let nextAbility = prev.ability
      if (mon.formes.length > 1) {
        const matchIdx = mon.formes.findIndex((f) => FORME_FORCED_ITEMS[f.calcName] === itemName)
        if (matchIdx !== -1 && matchIdx !== prev.formeIdx) {
          nextFormeIdx = matchIdx
          const nextForme = mon.formes[matchIdx]
          if (!nextForme.abilities.includes(nextAbility)) {
            nextAbility = getDefaultAbility(nextForme.abilities)
          }
        }
      }
      return {
        ...prev,
        formeIdx: nextFormeIdx,
        ability: nextAbility,
        item: itemName,
      }
    })
    setField((prev) => applyAbilityEffectsToField(nextCfg.ability, side, prev))
  }

  const handleSetMoveName = (side: SideKey, mIdx: number, moveVal: string) => {
    updateSideConfig(side, (prev) => {
      const nextMoves = [...prev.moves] as [string, string, string, string]
      nextMoves[mIdx] = moveVal
      return {
        ...prev,
        moves: nextMoves,
      }
    })
    setSelectedMove({ side, idx: mIdx })
  }

  const handleSaveNewSet = (side: SideKey) => {
    setSetNotice('')
    const key = side === 'a' ? keyA : keyB
    const cfg = side === 'a' ? cfgA : cfgB
    const list = side === 'a' ? setsA : setsB
    const sig = serializeSetSignature(cfg)
    const dupIdx = list.findIndex((s) => serializeSetSignature(s) === sig)
    if (dupIdx !== -1) {
      setSetNotice(`This exact set is already saved in ${list[dupIdx].label}.`)
      updateSideConfig(side, (prev) => ({ ...prev, activeSetSlot: dupIdx }))
      return
    }
    if (list.length >= 5) {
      setSetNotice('Maximum of 5 unique sets reached. Select a slot and click Overwrite.')
      return
    }
    const newSlotIdx = list.length
    const nextList: SavedSet[] = [
      ...list,
      {
        label: `Set ${newSlotIdx + 1}`,
        formeIdx: cfg.formeIdx,
        sps: { ...cfg.sps },
        nature: cfg.nature,
        ability: cfg.ability,
        item: cfg.item,
        moves: [...cfg.moves] as [string, string, string, string],
      },
    ]
    setSavedSets((prev) => ({ ...prev, [key]: nextList }))
    updateSideConfig(side, (prev) => ({ ...prev, activeSetSlot: newSlotIdx }))
  }

  const handleOverwriteSet = (side: SideKey) => {
    setSetNotice('')
    const key = side === 'a' ? keyA : keyB
    const cfg = side === 'a' ? cfgA : cfgB
    const list = side === 'a' ? setsA : setsB
    const targetIdx = cfg.activeSetSlot || 0
    const sig = serializeSetSignature(cfg)
    const dupIdx = list.findIndex((s, i) => i !== targetIdx && serializeSetSignature(s) === sig)
    if (dupIdx !== -1) {
      setSetNotice(`Cannot overwrite: this exact set already exists in ${list[dupIdx].label}.`)
      return
    }
    const nextList = [...list]
    nextList[targetIdx] = {
      label: `Set ${targetIdx + 1}`,
      formeIdx: cfg.formeIdx,
      sps: { ...cfg.sps },
      nature: cfg.nature,
      ability: cfg.ability,
      item: cfg.item,
      moves: [...cfg.moves] as [string, string, string, string],
    }
    setSavedSets((prev) => ({ ...prev, [key]: nextList }))
  }

  const handleLoadSet = (side: SideKey, slotIdx: number) => {
    setSetNotice('')
    const list = side === 'a' ? setsA : setsB
    const saved = list[slotIdx]
    if (!saved) return
    updateSideConfig(side, () => ({
      formeIdx: saved.formeIdx,
      sps: { ...saved.sps },
      nature: saved.nature,
      ability: saved.ability,
      item: saved.item || '',
      moves: [...saved.moves] as [string, string, string, string],
      activeSetSlot: slotIdx,
    }))
    setField((prev) => applyAbilityEffectsToField(saved.ability, side, prev))
  }

  const toggleWeather = (w: Exclude<FieldEffectsState['weather'], ''>) => {
    setField((prev) => {
      const nextW = prev.weather === w ? '' : w
      autoTrackRef.current.lastManualWeather = nextW
      autoTrackRef.current.lastAutoWeather = { a: '', b: '' }
      return { ...prev, weather: nextW }
    })
  }

  const toggleTerrain = (t: Exclude<FieldEffectsState['terrain'], ''>) => {
    setField((prev) => {
      const nextT = prev.terrain === t ? '' : t
      autoTrackRef.current.lastManualTerrain = nextT
      autoTrackRef.current.lastAutoTerrain = { a: '', b: '' }
      return { ...prev, terrain: nextT }
    })
  }

  const toggleFairyAura = () => {
    setField((prev) => {
      const nextVal = !prev.isFairyAura
      autoTrackRef.current.lastManualFairyAura = nextVal
      autoTrackRef.current.lastAutoFairyAura = { a: false, b: false }
      return { ...prev, isFairyAura: nextVal }
    })
  }

  const toggleSideEffect = (side: SideKey, key: Exclude<keyof SideEffectsState, 'spikes'>) => {
    if (key === 'commander') {
      autoTrackRef.current.lastAutoCommander[side] = false
    }
    setField((prev) => ({
      ...prev,
      sides: {
        ...prev.sides,
        [side]: {
          ...prev.sides[side],
          [key]: !prev.sides[side][key],
        },
      },
    }))
  }

  const setSideSpikes = (side: SideKey, count: number) => {
    setField((prev) => ({
      ...prev,
      sides: {
        ...prev.sides,
        [side]: {
          ...prev.sides[side],
          spikes: count,
        },
      },
    }))
  }

  const clearAllEffects = () => {
    autoTrackRef.current = {
      lastManualWeather: '',
      lastAutoWeather: { a: '', b: '' },
      lastManualTerrain: '',
      lastAutoTerrain: { a: '', b: '' },
      lastManualFairyAura: false,
      lastAutoFairyAura: { a: false, b: false },
      lastAutoCommander: { a: false, b: false },
    }
    setField({
      weather: '',
      terrain: '',
      isFairyAura: false,
      sides: {
        a: createEmptySideEffects(),
        b: createEmptySideEffects(),
      },
    })
    setMoreOpen({ a: false, b: false })
  }

  if (orderedTeams.length === 0) {
    return (
      <div className="card empty-state">
        <Swords size={28} />
        <h3>No teams in this league yet</h3>
        <p>Add teams and draft Pokémon to compare matchups and calculate damage.</p>
      </div>
    )
  }

  const sideA = field.sides.a
  const sideB = field.sides.b

  const realA = calcChampionsRealStats(
    formeA.stats,
    cfgA.sps,
    cfgA.nature,
    sideA,
    formeA,
    cfgA,
    formeB,
    cfgB,
    field,
  )
  const realB = calcChampionsRealStats(
    formeB.stats,
    cfgB.sps,
    cfgB.nature,
    sideB,
    formeB,
    cfgB,
    formeA,
    cfgA,
    field,
  )

  const totalSpA = Object.values(cfgA.sps).reduce((s, v) => s + (Number(v) || 0), 0)
  const totalSpB = Object.values(cfgB.sps).reduce((s, v) => s + (Number(v) || 0), 0)
  const overSpA = totalSpA > 66 || Object.values(cfgA.sps).some((v) => Number(v) > 32)
  const overSpB = totalSpB > 66 || Object.values(cfgB.sps).some((v) => Number(v) > 32)

  const natObjA = NATURES_LIST.find((n) => n.name === cfgA.nature) || NATURES_LIST[0]
  const natObjB = NATURES_LIST.find((n) => n.name === cfgB.nature) || NATURES_LIST[0]

  const calcLearnedMoves = (
    attMon: MatchupMon,
    attForme: FormeOption,
    attCfg: MonConfig,
    defForme: FormeOption,
    defCfg: MonConfig,
    attSide: SideEffectsState,
    defSide: SideEffectsState,
  ) =>
    attCfg.moves.map((m) => {
      const learned = findLearnedMove(attMon.learnset, m)
      return learned
        ? runLiveShowdownCalc(attForme, attCfg, defForme, defCfg, learned, attSide, defSide, field)
        : unlearnedMoveResult(attMon.name, m)
    })
  const calcsA = calcLearnedMoves(monA, formeA, cfgA, formeB, cfgB, sideA, sideB)
  const calcsB = calcLearnedMoves(monB, formeB, cfgB, formeA, cfgA, sideB, sideA)
  const activeCalc = (selectedMove.side === 'a' ? calcsA : calcsB)[selectedMove.idx] || calcsA[0]

  const activeEffectTags: { cls: string; text: string }[] = []
  if (field.weather) activeEffectTags.push({ cls: 'global', text: `Weather: ${field.weather}` })
  if (field.terrain) activeEffectTags.push({ cls: 'global', text: `Terrain: ${field.terrain}` })
  if (field.isFairyAura) activeEffectTags.push({ cls: 'global', text: 'Fairy Aura' })

  const sideEffectNames: [Exclude<keyof SideEffectsState, 'spikes'>, string][] = [
    ['isTailwind', 'Tailwind'],
    ['isReflect', 'Reflect'],
    ['isLightScreen', 'Light Screen'],
    ['isAuroraVeil', 'Aurora Veil'],
    ['isHelpingHand', 'Helping Hand'],
    ['singleTarget', 'Single Target'],
    ['isFriendGuard', 'Friend Guard'],
    ['isSteelySpirit', 'Steely Spirit'],
    ['commander', 'Commander'],
    ['isSeeded', 'Leech Seed'],
    ['isSR', 'Stealth Rock'],
    ['isSaltCured', 'Salt Cure'],
    ['ingrain', 'Ingrain'],
    ['curse', 'Curse'],
    ['binding', 'Binding'],
    ['isCharge', 'Charge'],
    ['aquaRing', 'Aqua Ring'],
  ]

  ;(
    [
      ['a', monA.name],
      ['b', monB.name],
    ] as [SideKey, string][]
  ).forEach(([sKey, mName]) => {
    const s = field.sides[sKey]
    sideEffectNames.forEach(([k, label]) => {
      if (s[k]) activeEffectTags.push({ cls: `side-${sKey}`, text: `${mName}: ${label}` })
    })
    if (s.spikes > 0) {
      activeEffectTags.push({ cls: `side-${sKey}`, text: `${mName}: ${s.spikes} Spikes` })
    }
  })

  const countExtraActive = (side: SideKey) => {
    const s = field.sides[side]
    const extraKeys: Exclude<keyof SideEffectsState, 'spikes'>[] = [
      'isFriendGuard',
      'isSteelySpirit',
      'commander',
      'isSeeded',
      'isSR',
      'isSaltCured',
      'ingrain',
      'curse',
      'binding',
      'isCharge',
      'aquaRing',
    ]
    return extraKeys.filter((k) => s[k]).length + (s.spikes > 0 ? 1 : 0)
  }

  const managerName = (team: Team | undefined) => {
    if (!team) return '—'
    return (
      users.find((u) => u.id === team.manager_user_id)?.display_name ??
      `User #${team.manager_user_id}`
    )
  }

  const statRows: [string, StatKey][] = [
    ['HP', 'hp'],
    ['Atk', 'atk'],
    ['Def', 'def'],
    ['SpA', 'spa'],
    ['SpD', 'spd'],
    ['Spe', 'spe'],
  ]

  const extraItems: { key: Exclude<keyof SideEffectsState, 'spikes'>; label: string }[] = [
    { key: 'isFriendGuard', label: 'Friend Guard (0.75x Dmg)' },
    { key: 'isSteelySpirit', label: 'Steely Spirit (1.5x Steel)' },
    { key: 'commander', label: 'Commander (+2 All Stats)' },
    { key: 'isSeeded', label: 'Leech Seed (1/8 EOT)' },
    { key: 'isSR', label: 'Stealth Rock (Hazard)' },
    { key: 'isSaltCured', label: 'Salt Cure (1/8 or 1/4 EOT)' },
    { key: 'ingrain', label: 'Ingrain (+1/16 EOT)' },
    { key: 'curse', label: 'Curse (-1/4 EOT)' },
    { key: 'binding', label: 'Binding (-1/8 EOT)' },
    { key: 'isCharge', label: 'Charge (2x Next Elec)' },
    { key: 'aquaRing', label: 'Aqua Ring (+1/16 EOT)' },
  ]

  return (
    <div className="matchup-window">
      {/* TOPBAR WITH TOP-LEFT AND TOP-RIGHT LEAGUE ROSTER DROPDOWNS */}
      <div className="matchup-topbar">
        <div className="mt-team left">
          <div className="mt-team-info">
            <div className="mt-team-select-row">
              <select
                className="mt-roster-select side-a"
                aria-label="Select Team A roster"
                value={teamA?.id ?? ''}
                onChange={(e) => handleSelectTeam('a', Number(e.target.value))}
              >
                {orderedTeams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {teamName(t)}
                    {t.manager_user_id === userId ? ' (Your Team)' : ''}
                  </option>
                ))}
              </select>
              {teamA && (
                <span className="pts-badge">
                  {teamA.points_spent}/{teamA.point_budget} pts
                </span>
              )}
            </div>
            <div className="mt-sub">
              Manager: <strong>{managerName(teamA)}</strong> · {monsA.length} Pokémon drafted
            </div>
          </div>
        </div>

        <div className="mt-center">
          <span className="mt-round-pill">{snapshot.league.name} · Head-to-Head Matchup</span>
          <div className="mt-vs-row">
            <span className="mt-vs-team side-a">{teamA ? teamName(teamA) : 'Team A'}</span>
            <span className="mt-vs-badge">VS</span>
            <span className="mt-vs-team side-b">{teamB ? teamName(teamB) : 'Team B'}</span>
          </div>
        </div>

        <div className="mt-team right">
          <div className="mt-team-info">
            <div className="mt-team-select-row right">
              {teamB && (
                <span className="pts-badge">
                  {teamB.points_spent}/{teamB.point_budget} pts
                </span>
              )}
              <select
                className="mt-roster-select side-b"
                aria-label="Select Team B roster"
                value={teamB?.id ?? ''}
                onChange={(e) => handleSelectTeam('b', Number(e.target.value))}
              >
                {orderedTeams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {teamName(t)}
                    {t.manager_user_id === userId ? ' (Your Team)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="mt-sub">
              Manager: <strong>{managerName(teamB)}</strong> · {monsB.length} Pokémon drafted
            </div>
          </div>
        </div>
      </div>

      {setNotice && (
        <div className="notice-banner" role="status" style={{ margin: '8px 14px 0' }}>
          <span>{setNotice}</span>
        </div>
      )}

      <div className="champions-grid">
        {/* LEFT RAIL: TEAM A ROSTER */}
        <aside
          className="champ-rail left"
          aria-label={`${teamA ? teamName(teamA) : 'Team A'} Roster`}
        >
          <div className="champ-rail-head">
            <span style={{ color: 'var(--team-a)' }}>
              {teamA ? teamName(teamA) : 'Team A'} ({monsA.length}/{snapshot.league.roster_size})
            </span>
            <span>Select Fighter</span>
          </div>
          {monsA.length > 0 ? (
            monsA.map((p, idx) => (
              <button
                type="button"
                key={p.pickId}
                className={`champ-slot ${idx === activeIdxA ? 'active-a' : ''}`}
                onClick={() => handleSelectMon('a', idx)}
              >
                <div className="champ-sprite">
                  <PokemonImage item={p} />
                </div>
                <div className="champ-info">
                  <div className="champ-name-row">
                    <span className="champ-name">{p.name}</span>
                    <span className="pts-badge">{p.cost}p</span>
                  </div>
                  <div className="champ-sub-row">
                    <TypePills types={p.types} small />
                    <span className="champ-spe-tag">Spe {p.stats.spe}</span>
                  </div>
                </div>
              </button>
            ))
          ) : (
            <p className="muted" style={{ padding: '12px', fontSize: '12px' }}>
              No Pokémon drafted yet for {teamA ? teamName(teamA) : 'this team'}.
            </p>
          )}
        </aside>

        {/* CENTER STAGE: INSPECTOR & LIVE SHOWDOWN CALCULATOR */}
        <section className="champ-center">
          {/* 1. TOP PANE: FORME SWITCHER + SAVED SETS */}
          <div className="wf1-top-strip">
            {(
              [
                ['a', monA, cfgA, formeA, setsA],
                ['b', monB, cfgB, formeB, setsB],
              ] as [SideKey, MatchupMon, MonConfig, FormeOption, SavedSet[]][]
            ).map(([side, mon, cfg, forme, sets]) => (
              <div key={side} className={`wf1-mon-bar side-${side}`}>
                <div className="wf1-mon-head">
                  <div className="wf1-mon-id">
                    <PokemonImage item={forme.imageItem} />
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <strong style={{ fontSize: '14px' }}>
                          {mon.name}
                          {forme.label !== 'Base' && forme.label !== mon.name ? (
                            <span style={{ fontSize: '11px', color: 'var(--purple-text)' }}>
                              {' '}
                              ({forme.label})
                            </span>
                          ) : null}
                        </strong>
                        <span className="pts-badge">{mon.cost}p</span>
                      </div>
                      <div style={{ marginTop: '2px' }}>
                        <TypePills types={forme.types} small />
                      </div>
                    </div>
                  </div>

                  {mon.formes.length > 1 ? (
                    <div className="wf1-forme-pills" title="Switch Pokémon Forme">
                      {mon.formes.map((f, fIdx) => (
                        <button
                          type="button"
                          key={f.label}
                          className={`wf1-forme-btn ${cfg.formeIdx === fIdx ? 'active' : ''}`}
                          onClick={() => handleSetForme(side, fIdx)}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="wf1-single-forme-tag">Single Forme</span>
                  )}
                </div>

                <div className="wf1-sets-row">
                  <div className="wf1-set-slots">
                    <span className="wf1-sets-label">Saved Sets ({sets.length}/5):</span>
                    {[0, 1, 2, 3, 4].map((slotIdx) => {
                      const s = sets[slotIdx]
                      const isCurr = cfg.activeSetSlot === slotIdx && Boolean(s)
                      return s ? (
                        <button
                          type="button"
                          key={slotIdx}
                          className={`wf1-set-chip filled ${isCurr ? 'active' : ''}`}
                          onClick={() => handleLoadSet(side, slotIdx)}
                          title={`Load ${s.label} (${s.nature}, ${s.ability}${s.item ? ', ' + s.item : ''})`}
                        >
                          {s.label}
                        </button>
                      ) : (
                        <span
                          key={slotIdx}
                          className="wf1-set-chip"
                          style={{ opacity: 0.45 }}
                          title={`Empty Set Slot #${slotIdx + 1}`}
                        >
                          #{slotIdx + 1}
                        </span>
                      )
                    })}
                  </div>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button
                      type="button"
                      className="wf1-save-btn"
                      onClick={() => handleSaveNewSet(side)}
                      title="Save current SPs, Nature, Held Item, Ability & Moves as a new unique slot (max 5)"
                    >
                      + Save New
                    </button>
                    <button
                      type="button"
                      className="wf1-save-btn"
                      onClick={() => handleOverwriteSet(side)}
                      title={`Overwrite currently selected Set #${(cfg.activeSetSlot || 0) + 1}`}
                    >
                      Overwrite #{(cfg.activeSetSlot || 0) + 1}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* 2. DAMAGE OUTPUT DETAILS + 4-MOVE SELECTOR PANE */}
          <div className="wf1-calc-pane">
            <div className="wf1-detail-banner">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                  {activeCalc.fullDesc}
                </div>
                <span className={`wf1-ko-badge ${activeCalc.koClass}`}>{activeCalc.koText}</span>
              </div>
              <div
                style={{
                  fontSize: '11px',
                  color: 'var(--text-muted)',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                <strong>Damage Rolls (16):</strong> ({activeCalc.rolls})
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingTop: '2px',
              }}
            >
              <span
                style={{
                  fontSize: '10.5px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  color: 'var(--team-a)',
                }}
              >
                {monA.name} Moves vs. {monB.name} (HP {realB.hp})
              </span>
              <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-muted)' }}>
                Click a move to view rolls above
              </span>
              <span
                style={{
                  fontSize: '10.5px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  color: 'var(--team-b)',
                }}
              >
                {monB.name} Moves vs. {monA.name} (HP {realA.hp})
              </span>
            </div>

            <div className="wf1-calc-cols">
              {(
                [
                  ['a', monA, cfgA, calcsA],
                  ['b', monB, cfgB, calcsB],
                ] as [SideKey, MatchupMon, MonConfig, MoveCalcResult[]][]
              ).map(([side, mon, cfg, calcs]) => (
                <div key={side} className="wf1-move-list">
                  {cfg.moves.map((mv, mIdx) => {
                    const c = calcs[mIdx]
                    const isSel = selectedMove.side === side && selectedMove.idx === mIdx
                    const pickerOpen = movePicker?.side === side && movePicker.idx === mIdx
                    return (
                      <Fragment key={mIdx}>
                        <div
                          className={`wf1-move-card ${isSel ? 'selected' : 'collapsed'}`}
                          onClick={() => setSelectedMove({ side, idx: mIdx })}
                        >
                          <div className="wf1-move-top">
                            <TypePills types={[c.moveType]} small />
                            <button
                              type="button"
                              className={`wf1-move-input wf1-move-picker-btn ${mv ? '' : 'empty'}`.trim()}
                              aria-label={`${mon.name} Move ${mIdx + 1}`}
                              aria-haspopup="listbox"
                              aria-expanded={pickerOpen}
                              onClick={(e) => {
                                e.stopPropagation()
                                setSelectedMove({ side, idx: mIdx })
                                setMovePicker(pickerOpen ? null : { side, idx: mIdx })
                              }}
                            >
                              <span>{mv || 'Choose a move'}</span>
                              <ChevronDown size={13} aria-hidden="true" />
                            </button>
                            {!isSel && (
                              <span className={`wf1-ko-badge ${c.koClass}`}>{c.koText}</span>
                            )}
                            <span className="wf1-dmg-pct" style={{ color: `var(--team-${side})` }}>
                              {c.pctText}
                            </span>
                          </div>
                          <div className="wf1-hp-bar">
                            <div
                              style={{
                                width: `${Math.min(100, c.maxPct)}%`,
                                background:
                                  c.maxPct >= 100
                                    ? 'var(--crimson)'
                                    : c.maxPct >= 50
                                      ? 'var(--gold)'
                                      : `var(--team-${side})`,
                              }}
                            />
                          </div>
                          <div className="wf1-move-sub">
                            <span>
                              {c.minDmg}–{c.maxDmg} / {c.maxHP} HP · {c.category}
                            </span>
                            <span className={`wf1-ko-badge ${c.koClass}`}>{c.koText}</span>
                          </div>
                        </div>
                        {pickerOpen && (
                          <div
                            className="wf1-move-picker"
                            onMouseDown={(e) => {
                              // Clicking empty space inside the picker shouldn't steal focus and close it.
                              if (!(e.target as Element).closest('input, tr')) {
                                e.preventDefault()
                              }
                            }}
                            onBlur={(e) => {
                              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                setMovePicker(null)
                              }
                            }}
                          >
                            <MovePanel
                              moves={mon.learnset}
                              idPrefix={`matchup-${side}-${mIdx}`}
                              selectedMoveName={mv}
                              compact
                              autoFocus
                              onSelectMove={(move) => {
                                handleSetMoveName(side, mIdx, move.name)
                                setMovePicker(null)
                              }}
                              onClose={() => setMovePicker(null)}
                            />
                          </div>
                        )}
                      </Fragment>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* 3. COLLAPSIBLE WEATHER / TERRAIN / FIELD & SIDE EFFECTS MENU */}
          <div className="wf1-field-wrap">
            <div className={`wf1-field-bar ${activeEffectTags.length > 0 ? 'has-active' : ''}`}>
              <button
                type="button"
                className="wf1-field-toggle-btn"
                onClick={() => setEffectsMenuOpen((prev) => !prev)}
              >
                <span>Field & Side Effects</span>
                {activeEffectTags.length > 0 ? (
                  <span className="wf1-active-count-badge">{activeEffectTags.length} Active</span>
                ) : (
                  <span style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)' }}>
                    None
                  </span>
                )}
                <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                  {effectsMenuOpen ? '▲' : '▼'}
                </span>
              </button>

              <div className="wf1-active-tags">
                {activeEffectTags.length > 0 ? (
                  activeEffectTags.map((t, idx) => (
                    <span key={idx} className={`wf1-active-tag ${t.cls}`}>
                      {t.text}
                    </span>
                  ))
                ) : (
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    No weather, terrain, or side modifiers active
                  </span>
                )}
              </div>

              {activeEffectTags.length > 0 && (
                <button type="button" className="wf1-clear-btn" onClick={clearAllEffects}>
                  Clear
                </button>
              )}
            </div>

            {effectsMenuOpen && (
              <div className="wf1-field-popout">
                <div className="wf1-centered-mods">
                  <div className="wf1-mod-line">
                    <div className="wf1-mod-group">
                      <span className="wf1-mod-label">Weather</span>
                      {(['Sun', 'Rain', 'Sand', 'Snow'] as const).map((w) => (
                        <button
                          type="button"
                          key={w}
                          className={`wf1-mod-pill ${field.weather === w ? 'active' : ''}`}
                          onClick={() => toggleWeather(w)}
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="wf1-mod-line">
                    <div className="wf1-mod-group">
                      <span className="wf1-mod-label">Terrain</span>
                      {(['Electric', 'Grassy', 'Misty', 'Psychic'] as const).map((t) => (
                        <button
                          type="button"
                          key={t}
                          className={`wf1-mod-pill ${field.terrain === t ? 'active' : ''}`}
                          onClick={() => toggleTerrain(t)}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="wf1-mod-line">
                    <div className="wf1-mod-group">
                      <button
                        type="button"
                        className={`wf1-mod-pill ${field.isFairyAura ? 'active' : ''}`}
                        onClick={toggleFairyAura}
                      >
                        Fairy Aura
                      </button>
                    </div>
                  </div>
                </div>

                <div className="wf1-side-mods-grid">
                  {(
                    [
                      ['a', monA.name],
                      ['b', monB.name],
                    ] as [SideKey, string][]
                  ).map(([side, mName]) => {
                    const s = field.sides[side]
                    const extraCnt = countExtraActive(side)
                    return (
                      <div key={side} className="wf1-side-col">
                        <div
                          style={{
                            fontSize: '10px',
                            fontWeight: 800,
                            textTransform: 'uppercase',
                            color: `var(--team-${side})`,
                            textAlign: side === 'a' ? 'left' : 'right',
                          }}
                        >
                          {mName} Side
                        </div>
                        <div className="wf1-side-line">
                          <button
                            type="button"
                            className={`wf1-side-pill ${s.isTailwind ? `active-${side}` : ''}`}
                            onClick={() => toggleSideEffect(side, 'isTailwind')}
                          >
                            Tailwind
                          </button>
                        </div>
                        <div className="wf1-side-line">
                          <button
                            type="button"
                            className={`wf1-side-pill ${s.isReflect ? `active-${side}` : ''}`}
                            onClick={() => toggleSideEffect(side, 'isReflect')}
                          >
                            Reflect
                          </button>
                          <button
                            type="button"
                            className={`wf1-side-pill ${s.isLightScreen ? `active-${side}` : ''}`}
                            onClick={() => toggleSideEffect(side, 'isLightScreen')}
                          >
                            Light Screen
                          </button>
                        </div>
                        <div className="wf1-side-line">
                          <button
                            type="button"
                            className={`wf1-side-pill ${s.isAuroraVeil ? `active-${side}` : ''}`}
                            onClick={() => toggleSideEffect(side, 'isAuroraVeil')}
                          >
                            Aurora Veil
                          </button>
                        </div>
                        <div className="wf1-side-line">
                          <button
                            type="button"
                            className={`wf1-side-pill ${s.isHelpingHand ? `active-${side}` : ''}`}
                            onClick={() => toggleSideEffect(side, 'isHelpingHand')}
                          >
                            Helping Hand
                          </button>
                        </div>
                        <div className="wf1-side-line">
                          <button
                            type="button"
                            className={`wf1-side-pill ${s.singleTarget ? `active-${side}` : ''}`}
                            onClick={() => toggleSideEffect(side, 'singleTarget')}
                          >
                            Single Target
                          </button>
                        </div>
                        <div className="wf1-side-line">
                          <button
                            type="button"
                            className={`wf1-side-pill ${moreOpen[side] || extraCnt > 0 ? `active-${side}` : ''}`}
                            onClick={() =>
                              setMoreOpen((prev) => ({ ...prev, [side]: !prev[side] }))
                            }
                          >
                            More Effects {extraCnt > 0 ? `(${extraCnt})` : ''} ▾
                          </button>
                        </div>
                        {moreOpen[side] && (
                          <div className="wf1-more-pop">
                            {extraItems.map((it) => (
                              <label
                                key={it.key}
                                className={`wf1-effect-check ${s[it.key] ? 'active' : ''}`}
                                onClick={() => toggleSideEffect(side, it.key)}
                              >
                                <input
                                  type="checkbox"
                                  checked={Boolean(s[it.key])}
                                  readOnly
                                  style={{ pointerEvents: 'none', margin: 0 }}
                                />
                                <span>{it.label}</span>
                              </label>
                            ))}
                            <div
                              className={`wf1-effect-check ${s.spikes > 0 ? 'active' : ''}`}
                              style={{ justifyContent: 'space-between' }}
                            >
                              <span>Spikes</span>
                              <div style={{ display: 'inline-flex', gap: '2px' }}>
                                {[0, 1, 2, 3].map((n) => (
                                  <button
                                    type="button"
                                    key={n}
                                    style={{
                                      padding: '1px 5px',
                                      borderRadius: '4px',
                                      fontSize: '10px',
                                      fontWeight: 800,
                                      background:
                                        s.spikes === n ? 'var(--purple)' : 'var(--bg-modal)',
                                      color: s.spikes === n ? '#fff' : 'var(--text-muted)',
                                      border: '1px solid var(--border)',
                                    }}
                                    onClick={() => setSideSpikes(side, n)}
                                  >
                                    {n}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 4. BOTTOM PANE: STAT COMPARISON, SP ALLOCATION, NATURE, HELD ITEM & ABILITY */}
          <div className="wf1-stat-pane">
            <div className="wf1-sp-summary-row">
              <div className="wf1-sp-budget">
                <span style={{ color: 'var(--team-a)' }}>{monA.name} SPs:</span>
                <div className="wf1-sp-meter">
                  <div
                    className="wf1-sp-meter-fill"
                    style={{
                      width: `${Math.min(100, (totalSpA / 66) * 100)}%`,
                      background: overSpA ? 'var(--crimson)' : 'var(--team-a)',
                    }}
                  />
                </div>
                <span className={`wf1-sp-badge ${overSpA ? 'over' : ''}`}>
                  {totalSpA} / 66 SP {overSpA ? 'EXCEEDS IN-GAME LIMIT' : `(${66 - totalSpA} left)`}
                </span>
              </div>

              <span
                style={{
                  fontSize: '10.5px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.7px',
                  color: 'var(--text-muted)',
                }}
              >
                Stat Comparison & SP Allocation (Lv. 50)
              </span>

              <div className="wf1-sp-budget">
                <span className={`wf1-sp-badge ${overSpB ? 'over' : ''}`}>
                  {totalSpB} / 66 SP {overSpB ? 'EXCEEDS IN-GAME LIMIT' : `(${66 - totalSpB} left)`}
                </span>
                <div className="wf1-sp-meter">
                  <div
                    className="wf1-sp-meter-fill"
                    style={{
                      width: `${Math.min(100, (totalSpB / 66) * 100)}%`,
                      background: overSpB ? 'var(--crimson)' : 'var(--team-b)',
                    }}
                  />
                </div>
                <span style={{ color: 'var(--team-b)' }}>:{monB.name} SPs</span>
              </div>
            </div>

            <table className="wf1-stat-table">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>Base</th>
                  <th style={{ textAlign: 'left' }}>SP</th>
                  <th style={{ textAlign: 'center' }}>Align</th>
                  <th style={{ textAlign: 'center', color: 'var(--team-a)' }}>Stage</th>
                  <th style={{ textAlign: 'right', color: 'var(--team-a)' }}>Total</th>
                  <th style={{ textAlign: 'center', width: '74px' }}>Stat</th>
                  <th style={{ textAlign: 'left', color: 'var(--team-b)' }}>Total</th>
                  <th style={{ textAlign: 'center', color: 'var(--team-b)' }}>Stage</th>
                  <th style={{ textAlign: 'center' }}>Align</th>
                  <th style={{ textAlign: 'right' }}>SP</th>
                  <th style={{ textAlign: 'right' }}>Base</th>
                </tr>
              </thead>
              <tbody>
                {statRows.map(([label, key]) => {
                  const baseA = formeA.stats[key]
                  const baseB = formeB.stats[key]
                  const spA = Number(cfgA.sps[key]) || 0
                  const spB = Number(cfgB.sps[key]) || 0
                  const valA = realA[key]
                  const valB = realB[key]
                  const isSpe = key === 'spe'

                  let clsA = 'wf1-final-stat'
                  let clsB = 'wf1-final-stat'
                  if (isSpe) {
                    if (valA > valB) clsA += ' wf1-spe-winner-a'
                    else if (valB > valA) clsB += ' wf1-spe-winner-b'
                    else {
                      clsA += ' wf1-spe-tie'
                      clsB += ' wf1-spe-tie'
                    }
                  }

                  return (
                    <tr key={key} className={isSpe ? 'spe-row' : ''}>
                      <td style={{ color: 'var(--text-muted)' }}>{baseA}</td>
                      <td>
                        <div className="wf1-sp-ctrl">
                          <input
                            type="number"
                            min="0"
                            max="32"
                            value={spA}
                            onFocus={(e) => e.target.select()}
                            className={`wf1-sp-input ${spA > 32 || totalSpA > 66 ? 'over' : ''}`}
                            onChange={(e) => handleSetSp('a', key, e.target.value)}
                            aria-label={`${monA.name} ${label} SP`}
                          />
                          <div className="wf1-sp-pip-track" title={`${spA}/32 SP`}>
                            <div
                              className="wf1-sp-pip-fill"
                              style={{
                                width: `${Math.min(100, (spA / 32) * 100)}%`,
                                background: spA > 32 ? 'var(--crimson)' : 'var(--team-a)',
                              }}
                            />
                          </div>
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {key === 'hp' ? (
                          <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>—</span>
                        ) : (
                          <div className="wf1-nat-btns">
                            <button
                              type="button"
                              className={`wf1-nat-btn plus ${natObjA.plus === key ? 'active' : ''}`}
                              onClick={() => handleSetNatureMod('a', key, 'plus')}
                              title={`+10% ${label}`}
                            >
                              +
                            </button>
                            <button
                              type="button"
                              className={`wf1-nat-btn minus ${natObjA.minus === key ? 'active' : ''}`}
                              onClick={() => handleSetNatureMod('a', key, 'minus')}
                              title={`-10% ${label}`}
                            >
                              -
                            </button>
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {key === 'hp' ? (
                          <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>—</span>
                        ) : (
                          <StageSelect
                            value={cfgA.stages?.[key] || 0}
                            onChange={(v) => handleSetStage('a', key, v)}
                            label={`${monA.name} ${label} stage`}
                          />
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <span className={clsA}>{valA}</span>
                      </td>
                      <td
                        style={{
                          textAlign: 'center',
                          fontWeight: 800,
                          fontSize: '11px',
                          textTransform: 'uppercase',
                          color: isSpe ? 'var(--purple-text)' : 'var(--text-muted)',
                        }}
                      >
                        {label}
                      </td>
                      <td style={{ textAlign: 'left' }}>
                        <span className={clsB}>{valB}</span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {key === 'hp' ? (
                          <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>—</span>
                        ) : (
                          <StageSelect
                            value={cfgB.stages?.[key] || 0}
                            onChange={(v) => handleSetStage('b', key, v)}
                            label={`${monB.name} ${label} stage`}
                          />
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {key === 'hp' ? (
                          <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>—</span>
                        ) : (
                          <div className="wf1-nat-btns">
                            <button
                              type="button"
                              className={`wf1-nat-btn plus ${natObjB.plus === key ? 'active' : ''}`}
                              onClick={() => handleSetNatureMod('b', key, 'plus')}
                              title={`+10% ${label}`}
                            >
                              +
                            </button>
                            <button
                              type="button"
                              className={`wf1-nat-btn minus ${natObjB.minus === key ? 'active' : ''}`}
                              onClick={() => handleSetNatureMod('b', key, 'minus')}
                              title={`-10% ${label}`}
                            >
                              -
                            </button>
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="wf1-sp-ctrl" style={{ justifyContent: 'flex-end' }}>
                          <div className="wf1-sp-pip-track" title={`${spB}/32 SP`}>
                            <div
                              className="wf1-sp-pip-fill"
                              style={{
                                width: `${Math.min(100, (spB / 32) * 100)}%`,
                                background: spB > 32 ? 'var(--crimson)' : 'var(--team-b)',
                              }}
                            />
                          </div>
                          <input
                            type="number"
                            min="0"
                            max="32"
                            value={spB}
                            onFocus={(e) => e.target.select()}
                            className={`wf1-sp-input ${spB > 32 || totalSpB > 66 ? 'over' : ''}`}
                            onChange={(e) => handleSetSp('b', key, e.target.value)}
                            aria-label={`${monB.name} ${label} SP`}
                          />
                        </div>
                      </td>
                      <td style={{ textAlign: 'right', color: 'var(--text-muted)' }}>{baseB}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            {/* NATURE (STAT ALIGNMENT) + HELD ITEM + NATURAL ABILITIES + SKILL SWAP OVERRIDE */}
            <div className="wf1-config-grid">
              {(
                [
                  ['a', formeA, cfgA],
                  ['b', formeB, cfgB],
                ] as [SideKey, FormeOption, MonConfig][]
              ).map(([side, forme, cfg]) => {
                const isCustomAbil = !forme.abilities.includes(cfg.ability)
                const currItem = cfg.item || ''
                return (
                  <div key={side} className="wf1-config-card">
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                      <select
                        className="wf1-select"
                        style={{ width: '100%' }}
                        value={cfg.nature}
                        onChange={(e) => handleSetNature(side, e.target.value)}
                        aria-label={`Side ${side.toUpperCase()} Nature`}
                      >
                        {NATURES_LIST.map((n) => (
                          <option key={n.name} value={n.name}>
                            {n.label}
                          </option>
                        ))}
                      </select>

                      <select
                        className="wf1-select"
                        style={{ width: '100%' }}
                        value={currItem}
                        onChange={(e) => handleSetItem(side, e.target.value)}
                        aria-label={`Side ${side.toUpperCase()} Held Item`}
                      >
                        <option value="">Held Item: (None)</option>
                        {currItem && !KNOWN_HELD_ITEMS.has(currItem) && (
                          <option value={currItem}>{currItem}</option>
                        )}
                        <optgroup label="Popular Competitive Items">
                          {POPULAR_HELD_ITEMS.map((it) => (
                            <option key={it} value={it}>
                              {it}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="All Other Held Items (A–Z)">
                          {OTHER_HELD_ITEMS.map((it) => (
                            <option key={it} value={it}>
                              {it}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>

                    <div className="wf1-ability-chips">
                      {forme.abilities.map((a) => (
                        <button
                          type="button"
                          key={a}
                          className={`wf1-abil-btn ${cfg.ability === a ? 'active' : ''}`}
                          onClick={() => handleSetAbility(side, a)}
                        >
                          {a}
                        </button>
                      ))}
                      <select
                        className={`wf1-skillswap-select ${isCustomAbil ? 'active' : ''}`}
                        value={isCustomAbil ? cfg.ability : ''}
                        onChange={(e) => {
                          if (e.target.value) handleSetAbility(side, e.target.value)
                        }}
                        title="Override with any ability (Skill Swap, Doodle, Receiver, etc.)"
                        aria-label={`Side ${side.toUpperCase()} Other Ability`}
                      >
                        <option value="">{isCustomAbil ? `Other: ${cfg.ability}` : 'Other'}</option>
                        {SKILL_SWAP_ABILITIES.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* RIGHT RAIL: TEAM B ROSTER */}
        <aside
          className="champ-rail right"
          aria-label={`${teamB ? teamName(teamB) : 'Team B'} Roster`}
        >
          <div className="champ-rail-head">
            <span>Select Fighter</span>
            <span style={{ color: 'var(--team-b)' }}>
              {teamB ? teamName(teamB) : 'Team B'} ({monsB.length}/{snapshot.league.roster_size})
            </span>
          </div>
          {monsB.length > 0 ? (
            monsB.map((p, idx) => (
              <button
                type="button"
                key={p.pickId}
                className={`champ-slot ${idx === activeIdxB ? 'active-b' : ''}`}
                onClick={() => handleSelectMon('b', idx)}
              >
                <div className="champ-sprite">
                  <PokemonImage item={p} />
                </div>
                <div className="champ-info">
                  <div className="champ-name-row">
                    <span className="champ-name">{p.name}</span>
                    <span className="pts-badge">{p.cost}p</span>
                  </div>
                  <div className="champ-sub-row">
                    <TypePills types={p.types} small />
                    <span className="champ-spe-tag">Spe {p.stats.spe}</span>
                  </div>
                </div>
              </button>
            ))
          ) : (
            <p className="muted" style={{ padding: '12px', fontSize: '12px' }}>
              No Pokémon drafted yet for {teamB ? teamName(teamB) : 'this team'}.
            </p>
          )}
        </aside>
      </div>
    </div>
  )
}
