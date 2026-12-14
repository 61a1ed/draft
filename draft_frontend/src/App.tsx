import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  AlertTriangle,
  BookOpen,
  Bookmark,
  CalendarDays,
  Check,
  ChevronDown,
  ExternalLink,
  HelpCircle,
  History,
  Info,
  LayoutGrid,
  LogOut,
  Plus,
  Radio,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Swords,
  Table2,
  Target,
  Trash2,
  Trophy,
  Users,
  WifiOff,
  X,
} from 'lucide-react'
import { api, ApiError, errorMessage } from './lib/api'
import { useDraft } from './lib/useDraft'
import { useFavorites } from './lib/useFavorites'
import type { Draftable, LeagueSnapshot, Session, Team } from './lib/types'
import { teamAvatarStyle, teamName } from './lib/teamPresentation'
import { INITIAL_CATALOG_FILTERS, type CatalogFilterState } from './lib/catalogFilters'
import { Catalog, PokemonImage } from './components/Catalog'
import { TypePills } from './components/PokemonParts'
import { BigBoard } from './components/BigBoard'
import { DraftBoard } from './components/DraftBoard'
import { FloatingTurnTracker, TurnBanner } from './components/TurnBanner'
import { Modal } from './components/Modal'
import { PokemonDetails } from './components/PokemonDetails'
import { TeamSummaryModal } from './components/TeamSummaryModal'
import { LeagueSetup } from './components/LeagueSetup'
import { Tournament } from './components/Tournament'
import { Availability } from './components/Availability'
import { Matchups } from './components/Matchups'
import { ThemeToggle } from './components/ThemeToggle'

type View =
  'draft' | 'board' | 'catalog' | 'tournament' | 'matchups' | 'availability' | 'teams' | 'settings'

type MatchupContext = {
  owner: string
  teamAId: number | null
  teamBId: number | null
  nonce: number
}

type AvailabilityContext = {
  owner: string
  teamId: number
  compareTeamId: number
  date?: string
}
type SelectedPick = { item: Draftable; revision: number; teamId: number | null }
const navItems = [
  { id: 'draft', label: 'Draft Pool', icon: LayoutGrid },
  { id: 'board', label: 'Draft board', icon: Table2 },
  { id: 'catalog', label: 'Pokedex & Favorites', icon: Bookmark },
  { id: 'teams', label: 'Rosters', icon: Users },
  { id: 'tournament', label: 'Tournament', icon: Trophy },
  { id: 'matchups', label: 'Match ups', icon: Swords },
  { id: 'availability', label: 'Availability', icon: CalendarDays },
  { id: 'settings', label: 'League settings', icon: Settings2 },
] as const

function initials(name: string) {
  return name
    .split(' ')
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase()
}

function toSnakeSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function buildTeamDefenseUrl(items: Draftable[]): string | null {
  const typedItems = items.filter((item) => item.types && item.types.length > 0)
  if (typedItems.length === 0) return null
  const typesParams = typedItems.map(
    (item) => `types=${item.types!.map((t) => toSnakeSlug(t)).join('+')}`,
  )
  const abilitiesParam = `abilities=${typedItems
    .map((item) => toSnakeSlug(item.abilities?.[0] || 'none') || 'none')
    .join('+')}`
  return `https://www.pkmn.help/defense/team/?${[...typesParams, abilitiesParam, 'format=simple'].join('&')}`
}

export interface DraftPlanSlotEntry {
  draftableId: number
  item: Draftable
  takenByOther: boolean
}

function TeamRoster({
  team,
  trainerName,
  snapshot,
  catalog,
  userId,
  busy = false,
  onSelect,
  onSelectTeam,
  onMatchupTeam,
  onSetRosterLock,
  compact = false,
  planEntries = [],
  planBusy = false,
  replacingDraftableId = null,
  onStartReplace,
  onCancelReplace,
  onRemovePlan,
  onMovePlan,
}: {
  team: Team
  trainerName?: string
  snapshot: LeagueSnapshot
  catalog: Draftable[]
  userId: number
  busy?: boolean
  onSelect: (item: Draftable) => void
  onSelectTeam?: (team: Team) => void
  onMatchupTeam?: (team: Team) => void
  onSetRosterLock?: (teamId: number, locked: boolean) => void
  compact?: boolean
  planEntries?: DraftPlanSlotEntry[]
  planBusy?: boolean
  replacingDraftableId?: number | null
  onStartReplace?: (draftableId: number) => void
  onCancelReplace?: () => void
  onRemovePlan?: (draftableId: number) => void
  onMovePlan?: (draftableId: number, direction: -1 | 1) => void
}) {
  const picks = snapshot.rosters.filter((pick) => pick.team_id === team.id)
  const isMyTeam = team.manager_user_id === userId
  const minRosterSize = snapshot.league.min_roster_size ?? snapshot.league.roster_size
  const pickedItems = picks
    .map((pick) => catalog.find((entry) => entry.id === pick.draftable_id))
    .filter((entry): entry is Draftable => Boolean(entry))
  const openSlotsCount = Math.max(0, snapshot.league.roster_size - picks.length)
  const visiblePlanEntries = isMyTeam ? planEntries.slice(0, openSlotsCount) : []
  const activePlannedItems = visiblePlanEntries
    .filter((entry) => !entry.takenByOther)
    .map((entry) => entry.item)
  const plannedCost = activePlannedItems.reduce((sum, item) => sum + item.point_cost, 0)
  const projectedRemaining = team.points_remaining - plannedCost
  const hasPlan = isMyTeam && visiblePlanEntries.length > 0
  const defenseUrl = isMyTeam ? buildTeamDefenseUrl([...pickedItems, ...activePlannedItems]) : null
  const [showAbilityNote, setShowAbilityNote] = useState(false)
  const replacingItem =
    replacingDraftableId !== null
      ? visiblePlanEntries.find((entry) => entry.draftableId === replacingDraftableId)?.item
      : null
  return (
    <section className={`card roster-panel ${compact ? 'compact' : ''}`}>
      <div className="roster-heading">
        <span className="team-avatar" style={teamAvatarStyle(team.color_rgb)}>
          {initials(teamName(team))}
        </span>
        <div className="roster-heading-copy">
          <span className="eyebrow">
            {isMyTeam ? 'YOUR TEAM' : `TEAM ${team.draft_position ?? '—'}`}
          </span>
          <h3>{teamName(team)}</h3>
          {trainerName && <p className="muted">Trainer: {trainerName}</p>}
        </div>
        {onSelectTeam && (
          <button
            type="button"
            className="button secondary roster-summary-button"
            aria-label={`View ${teamName(team)} team summary`}
            onClick={() => onSelectTeam(team)}
          >
            Summary
          </button>
        )}
        {onMatchupTeam && !isMyTeam && (
          <button
            type="button"
            className="button secondary roster-summary-button"
            aria-label={`Match up against ${teamName(team)}`}
            onClick={() => onMatchupTeam(team)}
          >
            <Swords size={14} />
            Match up
          </button>
        )}
      </div>
      <div className="budget-heading">
        <span>Points remaining</span>
        <strong>
          {team.points_remaining}
          <small> / {team.point_budget}</small>
        </strong>
      </div>
      {hasPlan && (
        <div
          className={`plan-budget-summary ${projectedRemaining < 0 ? 'over-budget' : ''}`}
          aria-label="Draft plan budget summary"
        >
          <span>
            Planned ({activePlannedItems.length}): <strong>{plannedCost} pts</strong>
          </span>
          <span>
            {projectedRemaining >= 0 ? (
              <>
                After plan: <strong>{projectedRemaining} pts left</strong>
              </>
            ) : (
              <>
                Over budget: <strong>{Math.abs(projectedRemaining)} pts over</strong>
              </>
            )}
          </span>
        </div>
      )}
      <div
        className={`budget-track ${hasPlan ? 'has-plan' : ''} ${projectedRemaining < 0 ? 'over-budget' : ''}`}
      >
        <span
          className="budget-fill-remaining"
          style={{
            width: `${
              team.point_budget > 0
                ? Math.max(
                    0,
                    ((hasPlan ? Math.max(0, projectedRemaining) : team.points_remaining) /
                      team.point_budget) *
                      100,
                  )
                : 0
            }%`,
          }}
        />
        {hasPlan && plannedCost > 0 && (
          <span
            className={`budget-fill-planned ${projectedRemaining < 0 ? 'over-budget' : ''}`}
            style={{
              width: `${
                team.point_budget > 0
                  ? Math.min(
                      (team.points_remaining / team.point_budget) * 100,
                      (plannedCost / team.point_budget) * 100,
                    )
                  : 0
              }%`,
            }}
          />
        )}
      </div>
      <div className="roster-subheading">
        <h4>{isMyTeam ? 'Your roster' : 'Team roster'}</h4>
        <span>
          {picks.length} / {snapshot.league.roster_size}
          {minRosterSize < snapshot.league.roster_size ? ` (min ${minRosterSize})` : ''}
        </span>
      </div>
      {replacingItem && (
        <div className="plan-replace-banner" role="status">
          <span>
            Replacing <strong>{replacingItem.name}</strong> ({replacingItem.point_cost} pts) — pick
            a replacement on the board
          </span>
          {onCancelReplace && (
            <button
              type="button"
              className="icon-button"
              aria-label={`Cancel replacing ${replacingItem.name}`}
              onClick={onCancelReplace}
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}
      {team.roster_locked && <p className="muted">Finished drafting (roster locked)</p>}
      {onSetRosterLock && team.can_lock_roster && (
        <button
          type="button"
          className="button secondary full-width"
          disabled={busy}
          onClick={() => onSetRosterLock(team.id, true)}
        >
          Finish drafting
        </button>
      )}
      {onSetRosterLock && team.can_unlock_roster && (
        <button
          type="button"
          className="button secondary full-width"
          disabled={busy}
          onClick={() => onSetRosterLock(team.id, false)}
        >
          Unlock roster
        </button>
      )}
      <div className="roster-slots">
        {Array.from({ length: snapshot.league.roster_size }, (_, index) => {
          const pick = picks[index]
          const item = pick ? catalog.find((entry) => entry.id === pick.draftable_id) : null
          if (pick) {
            return (
              <button
                type="button"
                className="roster-slot filled"
                key={pick.pick_id}
                disabled={!item}
                onClick={() => {
                  if (item) onSelect(item)
                }}
              >
                {item ? <PokemonImage item={item} /> : <span className="slot-placeholder">?</span>}
                <div>
                  <strong>{item?.name ?? `Pick ${pick.pick_number}`}</strong>
                  <div className="roster-slot-meta">
                    <small>Pick #{pick.pick_number}</small>
                    {item?.types && item.types.length > 0 && <TypePills types={item.types} small />}
                  </div>
                </div>
                <span className="slot-cost">
                  {pick.point_cost}
                  <small>pts</small>
                </span>
              </button>
            )
          }
          const planIndex = index - picks.length
          const planned =
            planIndex >= 0 && planIndex < visiblePlanEntries.length
              ? visiblePlanEntries[planIndex]
              : null
          if (planned) {
            const isReplacing = replacingDraftableId === planned.draftableId
            return (
              <div
                className={`roster-slot planned ${planned.takenByOther ? 'taken' : ''} ${isReplacing ? 'replacing' : ''}`}
                key={`planned-${planned.draftableId}`}
                aria-label={`Planned slot ${index + 1}: ${planned.item.name}`}
              >
                <button
                  type="button"
                  className="planned-slot-main"
                  onClick={() => onSelect(planned.item)}
                >
                  <PokemonImage item={planned.item} />
                  <div>
                    <strong>{planned.item.name}</strong>
                    <div className="roster-slot-meta">
                      <span
                        className={`plan-badge ${planned.takenByOther ? 'taken' : isReplacing ? 'replacing' : ''}`}
                      >
                        {planned.takenByOther ? 'Taken!' : isReplacing ? 'Replacing…' : 'Planned'}
                      </span>
                      {planned.item.types && planned.item.types.length > 0 && (
                        <TypePills types={planned.item.types} small />
                      )}
                    </div>
                  </div>
                </button>
                <div className="planned-slot-actions">
                  {onMovePlan && (
                    <>
                      <button
                        type="button"
                        className="icon-button planned-action-btn"
                        aria-label={`Move ${planned.item.name} up in plan`}
                        title="Move up"
                        disabled={planBusy || planIndex === 0}
                        onClick={() => onMovePlan(planned.draftableId, -1)}
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-button planned-action-btn"
                        aria-label={`Move ${planned.item.name} down in plan`}
                        title="Move down"
                        disabled={planBusy || planIndex >= visiblePlanEntries.length - 1}
                        onClick={() => onMovePlan(planned.draftableId, 1)}
                      >
                        <ArrowDown size={13} />
                      </button>
                    </>
                  )}
                  {onStartReplace && (
                    <button
                      type="button"
                      className={`icon-button planned-action-btn ${isReplacing ? 'active' : ''}`}
                      aria-label={
                        isReplacing
                          ? `Cancel replacing ${planned.item.name}`
                          : `Replace ${planned.item.name} in plan`
                      }
                      title={isReplacing ? 'Cancel replace' : 'Replace in plan'}
                      disabled={planBusy}
                      onClick={() =>
                        isReplacing ? onCancelReplace?.() : onStartReplace(planned.draftableId)
                      }
                    >
                      <RefreshCw size={13} />
                    </button>
                  )}
                  {onRemovePlan && (
                    <button
                      type="button"
                      className="icon-button planned-action-btn remove"
                      aria-label={`Remove ${planned.item.name} from plan`}
                      title="Remove from plan"
                      disabled={planBusy}
                      onClick={() => onRemovePlan(planned.draftableId)}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
                <span className="slot-cost">
                  {planned.item.point_cost}
                  <small>pts</small>
                </span>
              </div>
            )
          }
          return (
            <div className="roster-slot empty" key={`empty-${index}`}>
              <span className="slot-placeholder">
                <Plus size={17} />
              </span>
              <span>Open slot</span>
            </div>
          )
        })}
      </div>
      {isMyTeam && (
        <div className="roster-defense-footer">
          <div className="roster-defense-actions">
            {defenseUrl ? (
              <a
                className="button secondary full-width roster-defense-link"
                href={defenseUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Type defense chart
                <ExternalLink size={14} />
              </a>
            ) : (
              <button
                type="button"
                className="button secondary full-width roster-defense-link"
                disabled
                title="Draft at least one Pokémon with type data to view team type defense"
              >
                Type defense chart
                <ExternalLink size={14} />
              </button>
            )}
            <button
              type="button"
              className="icon-button roster-info-trigger"
              aria-label="Remember: Some abilities change type effectiveness"
              aria-expanded={showAbilityNote}
              title="Remember: Some abilities change type effectiveness"
              onClick={() => setShowAbilityNote((prev) => !prev)}
            >
              <Info size={16} />
            </button>
          </div>
          {showAbilityNote && (
            <p className="roster-ability-note" role="note">
              Remember: Some abilities change type effectiveness
            </p>
          )}
        </div>
      )}
    </section>
  )
}

function TestSignIn({
  onConnect,
  onClose,
}: {
  onConnect: (session: Session) => Promise<void>
  onClose: () => void
}) {
  const [error, setError] = useState('')
  const login = useMutation({ mutationFn: (name: string) => api.testLogin(name) })
  const busy = login.isPending
  const [username, setUsername] = useState('alice')
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const testLogin = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    try {
      const next = await login.mutateAsync(username)
      if (!mounted.current) return
      onClose()
      await onConnect(next)
    } catch (cause) {
      if (mounted.current) setError(errorMessage(cause))
    }
  }
  return (
    <Modal title="Use a test account" onClose={onClose}>
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      <form className="test-login" onSubmit={testLogin}>
        <span className="eyebrow">LOCAL TEST ACCOUNTS</span>
        <label className="field">
          Account
          <select value={username} onChange={(event) => setUsername(event.target.value)}>
            <option value="alice">Alice</option>
            <option value="bob">Bob</option>
            <option value="carol">Carol</option>
            <option value="eve">Eve</option>
            <option value="dave">Dave (spectator)</option>
          </select>
        </label>
        <button className="button secondary full-width" disabled={busy}>
          {busy ? 'Signing in…' : 'Use test account'}
        </button>
      </form>
    </Modal>
  )
}

export default function App() {
  const draft = useDraft()
  const { snapshot, session, catalog, mode } = draft
  const favorites = useFavorites({
    userId: mode === 'live' ? (session?.user.id ?? null) : null,
    ...(draft.leagueId !== null ? { leagueId: draft.leagueId } : {}),
    mutate: draft.mutate,
  })
  const workspaceBusy = draft.busy || favorites.busy
  const legacyOwner = mode === 'live' ? (session?.user.id ?? null) : null
  const [legacySaved, setLegacySaved] = useState<{ owner: number | null; ids: number[] }>({
    owner: null,
    ids: [],
  })
  useEffect(() => {
    let ids: number[] = []
    if (legacyOwner !== null) {
      try {
        const saved: unknown = JSON.parse(
          localStorage.getItem(`draft-club:watchlist:live:${legacyOwner}`) ?? '[]',
        )
        if (Array.isArray(saved))
          ids = [...new Set(saved.filter((id): id is number => Number.isInteger(id) && id > 0))]
      } catch {
        /* Browser storage may be unavailable. Account favorites remain usable. */
      }
    }
    setLegacySaved({ owner: legacyOwner, ids })
  }, [legacyOwner])
  const legacyWatchlist = legacySaved.owner === legacyOwner ? legacySaved.ids : []
  const activeTeam = snapshot?.teams.find((team) => team.id === snapshot.state.next_team_id)
  const myTeam = snapshot?.teams.find((team) => team.manager_user_id === session?.user.id)
  const rosterTeam = myTeam ?? activeTeam ?? snapshot?.teams[0]
  const commissioner = snapshot?.league.commissioner_user_id === session?.user.id
  const isLeagueParticipant = Boolean(commissioner || myTeam)
  const isSpectator = Boolean(snapshot && !isLeagueParticipant)
  const visibleNavItems = useMemo(
    () =>
      isSpectator
        ? navItems.filter((item) => item.id !== 'availability' && item.id !== 'settings')
        : navItems,
    [isSpectator],
  )
  const [view, setView] = useState<View>('draft')
  const initialViewOwner = useRef('')
  useEffect(() => {
    if (!snapshot || !session) {
      initialViewOwner.current = ''
      return
    }
    if (snapshot.league_id !== draft.leagueId) return
    const owner = `${session.user.id}:${snapshot.league_id}`
    if (initialViewOwner.current === owner) return
    initialViewOwner.current = owner
    setView((current) =>
      current === 'catalog'
        ? current
        : snapshot.state.status === 'setup' && !isSpectator
          ? 'settings'
          : 'draft',
    )
  }, [snapshot, draft.leagueId, session, isSpectator])
  useEffect(() => {
    if (isSpectator && (view === 'settings' || view === 'availability')) {
      setView('draft')
    }
  }, [isSpectator, view])
  const [availabilityContext, setAvailabilityContext] = useState<AvailabilityContext | null>(null)
  const availabilityOwner = `${session?.user.id ?? 0}:${draft.leagueId ?? 0}`
  const availabilityNavigation =
    availabilityContext?.owner === availabilityOwner ? availabilityContext : null
  const [matchupContext, setMatchupContext] = useState<MatchupContext | null>(null)
  const matchupNavigation = matchupContext?.owner === availabilityOwner ? matchupContext : null
  const openMatchup = (teamAId: number | null, teamBId: number | null) => {
    setMatchupContext((previous) => ({
      owner: availabilityOwner,
      teamAId,
      teamBId,
      nonce: (previous?.nonce ?? 0) + 1,
    }))
    setSummaryTeamId(null)
    setView('matchups')
  }
  const matchupAgainst = (team: Team) => openMatchup(myTeam?.id ?? null, team.id)
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [view])
  const [authError, setAuthError] = useState(() => {
    const code = new URLSearchParams(window.location.search).get('auth_error')
    return code ? new ApiError(400, code).message : ''
  })
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.has('auth_error')) {
      url.searchParams.delete('auth_error')
      window.history.replaceState(null, '', url)
    }
  }, [])
  const [testSignIn, setTestSignIn] = useState(false)
  const [create, setCreate] = useState(false)
  const [help, setHelp] = useState(false)
  const [selected, setSelected] = useState<SelectedPick | null>(null)
  const [summaryTeamId, setSummaryTeamId] = useState<number | null>(null)
  const [confirmPick, setConfirmPick] = useState(false)
  const [confirmAction, setConfirmAction] = useState<{
    kind: 'start' | 'undo'
    revision: number
  } | null>(null)
  const [confirmRosterLock, setConfirmRosterLock] = useState<{
    teamId: number
    revision: number
  } | null>(null)
  const closeTestSignIn = useCallback(() => setTestSignIn(false), [])
  const [chargePoints, setChargePoints] = useState(true)
  const [filterState, setFilterState] = useState<CatalogFilterState>(INITIAL_CATALOG_FILTERS)
  const [replacingDraftableId, setReplacingDraftableId] = useState<number | null>(null)
  useEffect(() => {
    setSelected(null)
    setSummaryTeamId(null)
    setConfirmPick(false)
    setConfirmAction(null)
    setConfirmRosterLock(null)
    setAvailabilityContext(null)
    setMatchupContext(null)
    setReplacingDraftableId(null)
  }, [draft.leagueId, mode, session?.user.id])
  useEffect(() => {
    setFilterState(INITIAL_CATALOG_FILTERS)
  }, [mode, session?.user.id])
  const myDraftedIds = useMemo(
    () =>
      new Set(
        snapshot && myTeam
          ? snapshot.rosters
              .filter((pick) => pick.team_id === myTeam.id)
              .map((pick) => pick.draftable_id)
          : [],
      ),
    [snapshot, myTeam],
  )
  const otherDraftedIds = useMemo(
    () =>
      new Set(
        snapshot
          ? snapshot.rosters
              .filter((pick) => !myTeam || pick.team_id !== myTeam.id)
              .map((pick) => pick.draftable_id)
          : [],
      ),
    [snapshot, myTeam],
  )
  const planEntries = useMemo<DraftPlanSlotEntry[]>(() => {
    const entries = favorites.planState?.entries ?? []
    const result: DraftPlanSlotEntry[] = []
    for (const entry of entries) {
      if (myDraftedIds.has(entry.draftable_id)) continue
      const item = catalog.find((candidate) => candidate.id === entry.draftable_id)
      if (!item) continue
      result.push({
        draftableId: entry.draftable_id,
        item,
        takenByOther: otherDraftedIds.has(entry.draftable_id),
      })
    }
    return result
  }, [favorites.planState?.entries, myDraftedIds, otherDraftedIds, catalog])
  const myOpenSlots =
    snapshot && myTeam ? Math.max(0, snapshot.league.roster_size - myDraftedIds.size) : 0
  const visiblePlanEntries = useMemo(
    () => planEntries.slice(0, myOpenSlots),
    [planEntries, myOpenSlots],
  )
  const plannedIds = useMemo(
    () => new Set(visiblePlanEntries.map((entry) => entry.draftableId)),
    [visiblePlanEntries],
  )
  const effectiveReplacingId =
    replacingDraftableId !== null &&
    visiblePlanEntries.some((entry) => entry.draftableId === replacingDraftableId)
      ? replacingDraftableId
      : null
  const replacingItem =
    effectiveReplacingId !== null
      ? (visiblePlanEntries.find((entry) => entry.draftableId === effectiveReplacingId)?.item ??
        null)
      : null
  const canAddMorePlans = visiblePlanEntries.length < myOpenSlots
  const planLocked =
    workspaceBusy || Boolean(favorites.planLoading) || !!favorites.readError || !myTeam
  const handleAddOrSwapPlan = (draftableId: number) => {
    if (planLocked) return
    if (effectiveReplacingId !== null) {
      if (effectiveReplacingId === draftableId) {
        setReplacingDraftableId(null)
        return
      }
      const targetToReplace = effectiveReplacingId
      void favorites
        .runPlan(async (plan) => {
          const allIds = plan.entries.map((entry) => entry.draftable_id)
          if (allIds.includes(draftableId)) {
            const nextOrder = allIds
              .filter((id) => id !== draftableId)
              .map((id) => (id === targetToReplace ? draftableId : id))
            await api.removeFavoritesEntry({
              p_list: plan.id,
              p_revision: plan.revision,
              p_draftable: targetToReplace,
            })
            return await api.setFavoritesOrder({
              p_list: plan.id,
              p_revision: plan.revision + 1,
              p_draftables: nextOrder,
            })
          }
          const idx = allIds.indexOf(targetToReplace)
          await api.addFavoritesEntry({
            p_list: plan.id,
            p_revision: plan.revision,
            p_draftable: draftableId,
          })
          await api.removeFavoritesEntry({
            p_list: plan.id,
            p_revision: plan.revision + 1,
            p_draftable: targetToReplace,
          })
          const nextOrder = [...allIds]
          if (idx >= 0) nextOrder[idx] = draftableId
          else nextOrder.push(draftableId)
          return await api.setFavoritesOrder({
            p_list: plan.id,
            p_revision: plan.revision + 2,
            p_draftables: nextOrder,
          })
        })
        .then((succeeded) => {
          if (succeeded) setReplacingDraftableId(null)
        })
      return
    }
    if (plannedIds.has(draftableId)) {
      void favorites.runPlan((plan) =>
        api.removeFavoritesEntry({
          p_list: plan.id,
          p_revision: plan.revision,
          p_draftable: draftableId,
        }),
      )
      return
    }
    if (visiblePlanEntries.length >= myOpenSlots) return
    void favorites.runPlan(async (plan) => {
      if (plan.entries.some((entry) => entry.draftable_id === draftableId)) return null
      return await api.addFavoritesEntry({
        p_list: plan.id,
        p_revision: plan.revision,
        p_draftable: draftableId,
      })
    })
  }
  const handleRemovePlan = (draftableId: number) => {
    if (planLocked) return
    if (effectiveReplacingId === draftableId) setReplacingDraftableId(null)
    void favorites.runPlan((plan) =>
      api.removeFavoritesEntry({
        p_list: plan.id,
        p_revision: plan.revision,
        p_draftable: draftableId,
      }),
    )
  }
  const handleMovePlan = (draftableId: number, direction: -1 | 1) => {
    if (planLocked) return
    void favorites.runPlan((plan) => {
      const allIds = plan.entries.map((entry) => entry.draftable_id)
      const visibleIds = visiblePlanEntries.map((entry) => entry.draftableId)
      const vIdx = visibleIds.indexOf(draftableId)
      const targetVIdx = vIdx + direction
      if (vIdx < 0 || targetVIdx < 0 || targetVIdx >= visibleIds.length) {
        return Promise.resolve(null)
      }
      const idA = visibleIds[vIdx]
      const idB = visibleIds[targetVIdx]
      const idxA = allIds.indexOf(idA)
      const idxB = allIds.indexOf(idB)
      if (idxA < 0 || idxB < 0) return Promise.resolve(null)
      const nextOrder = [...allIds]
      ;[nextOrder[idxA], nextOrder[idxB]] = [nextOrder[idxB], nextOrder[idxA]]
      return api.setFavoritesOrder({
        p_list: plan.id,
        p_revision: plan.revision,
        p_draftables: nextOrder,
      })
    })
  }
  const summaryTeam =
    summaryTeamId !== null
      ? (snapshot?.teams.find((team) => team.id === summaryTeamId) ?? null)
      : null
  const selectedLeagueName =
    draft.leagues.find((league) => league.id === draft.leagueId)?.name ??
    snapshot?.league.name ??
    'Choose league'
  const can = (kind: string) => snapshot?.actions.some((action) => action.kind === kind) ?? false
  const pickingForOther = Boolean(
    snapshot?.state.status === 'drafting' &&
    commissioner &&
    activeTeam &&
    activeTeam.manager_user_id !== session?.user.id,
  )
  const activeManager = draft.users.find((user) => user.id === activeTeam?.manager_user_id)
  const selectedTaken =
    selected && snapshot?.rosters.some((pick) => pick.draftable_id === selected.item.id)
  const pickChanged =
    selected &&
    (selected.revision !== snapshot?.revision || selected.teamId !== snapshot?.state.next_team_id)
  const cost = selected ? (chargePoints ? selected.item.point_cost : 0) : 0
  const maxSpendable = snapshot?.state.max_spendable_points ?? activeTeam?.points_remaining
  const pickAllowed =
    !selectedTaken &&
    !pickChanged &&
    can('pick') &&
    activeTeam &&
    cost <= activeTeam.points_remaining &&
    (maxSpendable === undefined || maxSpendable === null || cost <= maxSpendable)
  const setTeamRosterLock = (teamId: number, locked: boolean) => {
    if (!snapshot) return
    if (locked) {
      setConfirmRosterLock({ teamId, revision: snapshot.revision })
      return
    }
    void draft.mutate(() =>
      api.setTeamRosterLock({
        p_league: snapshot.league_id,
        p_revision: snapshot.revision,
        p_team: teamId,
        p_locked: false,
      }),
    )
  }
  const lockTargetTeam =
    confirmRosterLock && snapshot?.teams.find((team) => team.id === confirmRosterLock.teamId)
  const lockTargetPicks =
    lockTargetTeam && snapshot
      ? snapshot.rosters.filter((pick) => pick.team_id === lockTargetTeam.id).length
      : 0
  const openPick = (item: Draftable) => {
    setSelected({
      item,
      revision: snapshot?.revision ?? -1,
      teamId: snapshot?.state.next_team_id ?? null,
    })
    setConfirmPick(false)
    setChargePoints(true)
  }

  if (mode === 'loading')
    return (
      <div className="loading-page">
        <img src="/favicon.svg" alt="" />
        <h2>Loading…</h2>
        <span className="loading-bar" />
      </div>
    )

  if (mode === 'disconnected')
    return (
      <main className="loading-page empty-state">
        <ThemeToggle className="floating" />
        <img src="/favicon.svg" alt="" />
        <h2>{draft.sessionCheckFailed ? 'We couldn’t load your account' : 'Pokémon Draft'}</h2>
        {!draft.sessionCheckFailed && (
          <p>Sign in to create a league, draft Pokémon, and manage your team.</p>
        )}
        {authError && (
          <p className="inline-error" role="alert">
            {authError}
          </p>
        )}
        {draft.error && (
          <p className="inline-error" role="alert">
            {draft.error}
          </p>
        )}
        {draft.sessionCheckFailed ? (
          <button
            className="button primary"
            disabled={workspaceBusy}
            onClick={() => void draft.connect().catch(() => {})}
          >
            <RefreshCw size={16} />
            Try again
          </button>
        ) : (
          <form className="sign-in-form" action="/auth/login" method="get">
            <label className="field">
              Display name (optional)
              <input
                name="display_name"
                maxLength={80}
                autoComplete="nickname"
                aria-describedby="display-name-hint"
                disabled={workspaceBusy}
              />
            </label>
            <p id="display-name-hint">For new accounts. Leave blank to use your Google name.</p>
            <button className="button primary" disabled={workspaceBusy}>
              Sign in
              <ArrowRight size={16} />
            </button>
          </form>
        )}
        {import.meta.env.DEV && import.meta.env.VITE_ENABLE_TEST_LOGIN === 'true' && (
          <>
            <button
              className="button text-button"
              disabled={workspaceBusy}
              onClick={() => setTestSignIn(true)}
            >
              Use a test account
            </button>
            {testSignIn && <TestSignIn onConnect={draft.connect} onClose={closeTestSignIn} />}
          </>
        )}
      </main>
    )

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#"
          onClick={(event) => {
            event.preventDefault()
            setView('draft')
          }}
        >
          <img src="/favicon.svg" alt="" />
          <span>
            Pokémon
            <br />
            Draft
          </span>
        </a>
        <div className="workspace-label">LEAGUE</div>
        <label className="league-switch">
          <span className="league-icon">
            <Trophy size={18} />
          </span>
          <span className="league-switch-copy">
            <span>Pokémon draft league</span>
            <strong className="league-switch-value">{selectedLeagueName}</strong>
          </span>
          <ChevronDown size={14} />
          <select
            aria-label="Choose league"
            value={draft.leagueId ?? ''}
            disabled={workspaceBusy}
            onChange={(event) => {
              draft.selectLeague(Number(event.target.value))
              setView('draft')
            }}
          >
            {draft.leagues.length ? (
              draft.leagues.map((league) => (
                <option key={league.id} value={league.id}>
                  {league.name}
                </option>
              ))
            ) : (
              <option value="">Choose league</option>
            )}
          </select>
        </label>
        <nav className="main-nav" aria-label="Main navigation">
          {visibleNavItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={view === id ? 'active' : ''}
              aria-label={label}
              aria-current={view === id ? 'page' : undefined}
              onClick={() => {
                if (id === 'availability') setAvailabilityContext(null)
                if (id === 'matchups') setMatchupContext(null)
                setView(id)
              }}
            >
              <Icon size={18} />
              <span>{label}</span>
              {id === 'draft' && snapshot?.state.status === 'drafting' && (
                <span className="nav-dot" />
              )}
              {id === 'settings' && myTeam && !myTeam.metadata_complete && (
                <span className="nav-dot" aria-label="Team setup needed" />
              )}
            </button>
          ))}
        </nav>
        <button className="new-league" disabled={workspaceBusy} onClick={() => setCreate(true)}>
          <Plus size={16} />
          Create a league
        </button>
        <div className="sidebar-bottom">
          <button className="help-button" onClick={() => setHelp(true)}>
            <HelpCircle size={17} />
            Drafting guide
            <BookOpen size={14} />
          </button>
          <div className="profile">
            <span className="user-avatar">{initials(session?.user.display_name ?? 'Guest')}</span>
            <div>
              <strong>{session?.user.display_name ?? 'Guest'}</strong>
              <small>
                {commissioner ? 'Commissioner' : isSpectator ? 'Spectator' : 'League member'}
              </small>
            </div>
            <button
              className="icon-button"
              aria-label="Sign out"
              disabled={workspaceBusy}
              onClick={() => void draft.logout()}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace
            <ChevronDown className="breadcrumb-arrow" size={12} />
            <strong>{navItems.find((item) => item.id === view)?.label}</strong>
          </div>
          <div className="topbar-actions">
            <span className={`connection ${draft.connection === 'connected' ? 'connected' : ''}`}>
              {draft.connection === 'connected' ? (
                <>
                  <span />
                  Live updates
                </>
              ) : draft.connection === 'closed' ? (
                <>
                  <RefreshCw size={13} /> Automatic refresh
                </>
              ) : (
                <>
                  <WifiOff size={13} />
                  {draft.connection === 'reconnecting' ? 'Reconnecting' : 'Connecting'}
                </>
              )}
            </span>
            <span className="topbar-divider" />
            <button
              className="icon-button"
              disabled={workspaceBusy}
              aria-label="Refresh all data"
              onClick={() => {
                setSelected(null)
                setConfirmPick(false)
                setConfirmAction(null)
                void draft.refreshData()
              }}
              title="Refresh leagues, catalog, favorites, draft, tournament, and availability"
            >
              <RefreshCw size={16} />
            </button>
            <span className="user-avatar small">
              {initials(session?.user.display_name ?? 'Guest')}
            </span>
            <ThemeToggle />
          </div>
        </header>
        <main>
          <div className="mobile-league-toolbar">
            <label>
              League
              <select
                aria-label="Choose league on mobile"
                value={draft.leagueId ?? ''}
                disabled={workspaceBusy}
                onChange={(event) => {
                  draft.selectLeague(Number(event.target.value))
                  setView('draft')
                }}
              >
                {draft.leagues.length ? (
                  draft.leagues.map((league) => (
                    <option value={league.id} key={league.id}>
                      {league.name}
                    </option>
                  ))
                ) : (
                  <option value="">No leagues yet</option>
                )}
              </select>
            </label>
            <button
              className="icon-button"
              aria-label="Create a league on mobile"
              disabled={workspaceBusy}
              onClick={() => setCreate(true)}
            >
              <Plus size={18} />
            </button>
            <button
              className="icon-button"
              aria-label="Sign out on mobile"
              disabled={workspaceBusy}
              onClick={() => void draft.logout()}
            >
              <LogOut size={17} />
            </button>
          </div>
          {draft.notice && (
            <div className="error-banner notice-banner" role="status">
              <span>{draft.notice}</span>
              <button
                className="icon-button"
                aria-label="Dismiss notice"
                onClick={() => draft.setNotice('')}
              >
                <X size={18} />
              </button>
            </div>
          )}
          {(authError || draft.error) && (
            <div className="error-banner" role="alert">
              <span>{authError || draft.error}</span>
              <button
                className="icon-button"
                aria-label="Dismiss error"
                onClick={() => (authError ? setAuthError('') : draft.setError(''))}
              >
                <X size={18} />
              </button>
            </div>
          )}
          <div className="page-heading">
            <div>
              <h1>{navItems.find((item) => item.id === view)?.label}</h1>
            </div>
            {snapshot && (
              <span className="season-badge">
                <Trophy size={15} />
                {snapshot.league.name}
              </span>
            )}
          </div>
          {view === 'catalog' ? (
            <Catalog
              key={session!.user.id}
              catalog={catalog}
              snapshot={snapshot}
              userId={session!.user.id}
              favorites={favorites}
              legacyWatchlist={legacyWatchlist}
              busy={draft.busy}
              onSelect={openPick}
              filterState={filterState}
              onFilterStateChange={setFilterState}
            />
          ) : view === 'draft' && !snapshot && draft.leagueId === null ? (
            <BigBoard
              key={session!.user.id}
              catalog={catalog}
              snapshot={null}
              userId={session!.user.id}
              favorites={favorites}
              onSelect={openPick}
              filterState={filterState}
              onFilterStateChange={setFilterState}
            />
          ) : !snapshot ? (
            <div className="card empty-state">
              <Trophy size={34} />
              <h2>{draft.leagueId !== null ? 'Loading league…' : 'No leagues'}</h2>
              {draft.leagueId === null && (
                <div className="empty-state-actions">
                  <button className="button primary" onClick={() => setCreate(true)}>
                    <Plus size={16} /> Create league
                  </button>
                  <button className="button secondary" onClick={() => setView('draft')}>
                    <LayoutGrid size={16} /> Browse Draft Pool
                  </button>
                  <button className="button secondary" onClick={() => setView('catalog')}>
                    <Bookmark size={16} /> Browse Pokedex & Favorites
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              {view === 'draft' && (
                <>
                  <TurnBanner
                    snapshot={snapshot}
                    catalog={catalog}
                    userId={session!.user.id}
                    busy={workspaceBusy}
                    onSelectPick={openPick}
                    onOpenSettings={isSpectator ? undefined : () => setView('settings')}
                    onStartDraft={
                      isSpectator
                        ? undefined
                        : () => setConfirmAction({ kind: 'start', revision: snapshot.revision })
                    }
                    onOpenTournament={() => setView('tournament')}
                    onSetRosterLock={setTeamRosterLock}
                  />
                  <div className="stats-grid">
                    <div className="stat-card">
                      <span className="stat-icon lavender">
                        <Users size={19} />
                      </span>
                      <div>
                        <span>Teams</span>
                        <strong>{String(snapshot.teams.length).padStart(2, '0')}</strong>
                      </div>
                    </div>
                    <div className="stat-card">
                      <span className="stat-icon mint">
                        <Target size={19} />
                      </span>
                      <div>
                        <span>Draft progress</span>
                        <strong>
                          {snapshot.state.active_pick_count}
                          <small>/ {snapshot.state.required_pick_count} picks made</small>
                        </strong>
                      </div>
                    </div>
                    <div className="stat-card">
                      <span className="stat-icon peach">
                        <ShieldCheck size={19} />
                      </span>
                      <div>
                        <span>{myTeam ? 'Your available points' : 'Current team’s points'}</span>
                        <strong>{(myTeam ?? activeTeam)?.points_remaining ?? '—'}</strong>
                      </div>
                    </div>
                  </div>
                  <div className="draft-layout">
                    <BigBoard
                      key={session!.user.id}
                      catalog={catalog}
                      snapshot={snapshot}
                      userId={session!.user.id}
                      favorites={isSpectator ? undefined : favorites}
                      onSelect={openPick}
                      filterState={filterState}
                      onFilterStateChange={setFilterState}
                      plannedIds={plannedIds}
                      canAddMorePlans={canAddMorePlans}
                      planBusy={planLocked}
                      replacingItem={replacingItem}
                      onTogglePlan={myTeam ? handleAddOrSwapPlan : undefined}
                      onCancelReplace={() => setReplacingDraftableId(null)}
                    />
                    <aside className="draft-aside">
                      {rosterTeam && (
                        <TeamRoster
                          team={rosterTeam}
                          snapshot={snapshot}
                          catalog={catalog}
                          userId={session!.user.id}
                          busy={workspaceBusy}
                          onSelect={openPick}
                          onSelectTeam={(team) => setSummaryTeamId(team.id)}
                          onSetRosterLock={setTeamRosterLock}
                          compact
                          planEntries={planEntries}
                          planBusy={planLocked}
                          replacingDraftableId={effectiveReplacingId}
                          onStartReplace={(draftableId) => setReplacingDraftableId(draftableId)}
                          onCancelReplace={() => setReplacingDraftableId(null)}
                          onRemovePlan={handleRemovePlan}
                          onMovePlan={handleMovePlan}
                        />
                      )}
                      <section className="card order-panel">
                        <div className="panel-title">
                          <h3>Draft order</h3>
                          <span className="mini-pill">Snake</span>
                        </div>
                        {snapshot.teams.map((team, index) => (
                          <div
                            className={`order-row clickable-team ${team.id === activeTeam?.id ? 'current' : ''}`}
                            key={team.id}
                            role="button"
                            tabIndex={0}
                            aria-label={`View ${teamName(team)} team summary`}
                            onClick={() => setSummaryTeamId(team.id)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault()
                                setSummaryTeamId(team.id)
                              }
                            }}
                          >
                            <span className="order-number">
                              {String(team.draft_position ?? index + 1).padStart(2, '0')}
                            </span>
                            <span className="tiny-avatar" style={teamAvatarStyle(team.color_rgb)}>
                              {initials(teamName(team))}
                            </span>
                            <strong>{teamName(team)}</strong>
                            {team.id === activeTeam?.id ? (
                              <Radio size={14} />
                            ) : (
                              team.manager_user_id === session?.user.id && (
                                <span className="you-label">You</span>
                              )
                            )}
                          </div>
                        ))}
                        <p>
                          <ArrowDown size={13} />
                          Order reverses each round
                        </p>
                      </section>
                      {can('undo') && (
                        <button
                          className="undo-button"
                          disabled={workspaceBusy}
                          onClick={() =>
                            setConfirmAction({ kind: 'undo', revision: snapshot.revision })
                          }
                        >
                          <History size={14} />
                          Undo last pick
                        </button>
                      )}
                    </aside>
                  </div>
                </>
              )}
              {view === 'board' && (
                <DraftBoard
                  snapshot={snapshot}
                  catalog={catalog}
                  userId={session!.user.id}
                  busy={workspaceBusy}
                  onSelect={openPick}
                  onSelectTeam={(team) => setSummaryTeamId(team.id)}
                  onOpenSettings={isSpectator ? undefined : () => setView('settings')}
                  onStartDraft={
                    isSpectator
                      ? undefined
                      : () => setConfirmAction({ kind: 'start', revision: snapshot.revision })
                  }
                  onOpenTournament={() => setView('tournament')}
                  onSetRosterLock={setTeamRosterLock}
                />
              )}
              {view === 'teams' && (
                <div className="teams-grid">
                  {snapshot.teams.length ? (
                    snapshot.teams.map((team) => (
                      <TeamRoster
                        key={team.id}
                        team={team}
                        trainerName={
                          draft.users.find((user) => user.id === team.manager_user_id)?.display_name
                        }
                        snapshot={snapshot}
                        catalog={catalog}
                        userId={session!.user.id}
                        busy={workspaceBusy}
                        onSelect={openPick}
                        onSelectTeam={(selectedTeam) => setSummaryTeamId(selectedTeam.id)}
                        onMatchupTeam={matchupAgainst}
                        onSetRosterLock={setTeamRosterLock}
                        planEntries={planEntries}
                        planBusy={planLocked}
                        replacingDraftableId={effectiveReplacingId}
                        onStartReplace={(draftableId) => setReplacingDraftableId(draftableId)}
                        onCancelReplace={() => setReplacingDraftableId(null)}
                        onRemovePlan={handleRemovePlan}
                        onMovePlan={handleMovePlan}
                      />
                    ))
                  ) : (
                    <div className="card empty-state">
                      <Users size={28} />
                      <h3>No teams yet</h3>
                      <p>
                        {isSpectator
                          ? 'The commissioner has not added teams yet.'
                          : 'Add teams in League settings.'}
                      </p>
                      {!isSpectator && (
                        <button className="button primary" onClick={() => setView('settings')}>
                          Set up teams
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
              {view === 'tournament' && (
                <Tournament
                  key={`${session!.user.id}:${snapshot.league_id}`}
                  snapshot={snapshot}
                  userId={session!.user.id}
                  users={draft.users}
                  busy={draft.busy}
                  mutate={draft.mutate}
                  onCompareAvailability={
                    isSpectator
                      ? undefined
                      : (teamId, compareTeamId, date) => {
                          setAvailabilityContext({
                            owner: availabilityOwner,
                            teamId,
                            compareTeamId,
                            date,
                          })
                          setView('availability')
                        }
                  }
                  onOpenMatchup={(teamAId, teamBId) => openMatchup(teamAId, teamBId)}
                />
              )}
              {view === 'matchups' && (
                <Matchups
                  key={JSON.stringify([
                    availabilityOwner,
                    matchupNavigation?.teamAId ?? null,
                    matchupNavigation?.teamBId ?? null,
                    matchupNavigation?.nonce ?? 0,
                  ])}
                  snapshot={snapshot}
                  catalog={catalog}
                  userId={session!.user.id}
                  users={draft.users}
                  initialTeamAId={matchupNavigation?.teamAId ?? null}
                  initialTeamBId={matchupNavigation?.teamBId ?? null}
                />
              )}
              {view === 'availability' && (
                <Availability
                  key={JSON.stringify([
                    availabilityOwner,
                    availabilityNavigation?.teamId,
                    availabilityNavigation?.compareTeamId,
                    availabilityNavigation?.date,
                  ])}
                  snapshot={snapshot}
                  userId={session!.user.id}
                  busy={draft.busy}
                  mutate={draft.mutate}
                  initialTeamId={availabilityNavigation?.teamId}
                  initialCompareTeamId={availabilityNavigation?.compareTeamId}
                  initialDate={availabilityNavigation?.date}
                />
              )}
              {view === 'settings' && (
                <LeagueSetup
                  key={`${session!.user.id}:${snapshot.league_id}`}
                  snapshot={snapshot}
                  userId={session!.user.id}
                  users={draft.users}
                  busy={draft.busy}
                  onMutation={draft.mutate}
                  onStartDraft={() =>
                    setConfirmAction({ kind: 'start', revision: snapshot.revision })
                  }
                />
              )}
            </>
          )}
        </main>
        {snapshot &&
          session &&
          snapshot.state.status === 'drafting' &&
          view !== 'draft' &&
          view !== 'board' && (
            <FloatingTurnTracker
              snapshot={snapshot}
              catalog={catalog}
              userId={session.user.id}
              onSelectPick={openPick}
              onGoToDraft={() => setView('draft')}
            />
          )}
      </div>
      {summaryTeam && snapshot && (
        <TeamSummaryModal
          team={summaryTeam}
          snapshot={snapshot}
          catalog={catalog}
          users={draft.users}
          userId={session?.user.id}
          onClose={() => setSummaryTeamId(null)}
          onMatchupTeam={matchupAgainst}
        />
      )}
      {help && (
        <Modal title="Draft rules" onClose={() => setHelp(false)}>
          <div className="guide">
            <p>
              <strong>Setup</strong>Create a league, add managers with a point budget, and save a
              draft order. Each manager needs to sign in at least once before you can add them.
            </p>
            <p>
              <strong>Pick order</strong>Teams pick in snake order: first to last, then last to
              first. Choose an available Pokémon you can afford. The commissioner can also pick on
              the current team’s behalf.
            </p>
            <p>
              <strong>Rosters and budgets</strong>Each Pokémon can only be drafted once per league.
              A pick cannot exceed the team’s remaining points unless the commissioner waives its
              cost.
            </p>
            <p>
              <strong>Timer and undo</strong>The timer is informational; it doesn’t make automatic
              picks. Commissioners can undo the last pick, which refunds its original cost. Draft
              settings are locked once the draft begins, but teams can still be renamed.
            </p>
          </div>
          <button className="button primary full-width" onClick={() => setHelp(false)}>
            Close
          </button>
        </Modal>
      )}
      {create && (
        <CreateLeague
          error={draft.error}
          busy={draft.busy}
          onClose={() => setCreate(false)}
          onSubmit={async (name, size, seconds, minSize) => {
            if (await draft.createLeague(name, size, seconds, minSize)) {
              setCreate(false)
              setView('settings')
            }
          }}
        />
      )}
      {selected && !confirmPick && (
        <Modal
          title={snapshot ? 'Pick details' : 'Pokémon details'}
          onClose={() => {
            setSelected(null)
            setConfirmPick(false)
          }}
        >
          <PokemonDetails key={selected.item.id} item={selected.item} />
          {pickingForOther && activeTeam && (
            <div className="commissioner-pick-warning" role="alert">
              <AlertTriangle size={18} />
              <div>
                <strong>Commissioner override — Picking for {teamName(activeTeam)}</strong>
                <p>
                  It is currently{' '}
                  {activeManager
                    ? `${activeManager.display_name}’s (${teamName(activeTeam)})`
                    : `${teamName(activeTeam)}’s`}{' '}
                  turn, not yours. Any pick you submit will be added to their roster.
                </p>
              </div>
            </div>
          )}
          {snapshot && (
            <div className={`pick-summary ${pickingForOther ? 'is-proxy-pick' : ''}`}>
              <span>
                Drafting for
                <strong>
                  {activeTeam
                    ? `${teamName(activeTeam)}${activeTeam.manager_user_id === session?.user.id ? ' (You)' : ' (Other manager)'}`
                    : 'No active turn'}
                </strong>
              </span>
              <span>
                Points after pick
                <strong>{activeTeam ? activeTeam.points_remaining - cost : '—'}</strong>
              </span>
            </div>
          )}
          {commissioner && can('pick') && !selectedTaken && (
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={!chargePoints}
                onChange={(event) => setChargePoints(!event.target.checked)}
              />
              Waive points for this pick<span>Commissioner</span>
            </label>
          )}
          {!snapshot ? (
            <p className="selection-notice">Choose a league to draft this Pokémon.</p>
          ) : selectedTaken ? (
            <p className="selection-notice">This Pokémon has already been drafted.</p>
          ) : isSpectator ? (
            <p className="selection-notice">You are spectating this league.</p>
          ) : pickChanged ? (
            <p className="selection-notice">
              The draft has changed. Close this window and select again to review the new turn.
            </p>
          ) : !can('pick') ? (
            <p className="selection-notice">
              {snapshot.state.status === 'setup'
                ? 'Start the draft before making a pick.'
                : snapshot.state.status === 'completed'
                  ? 'This draft is complete.'
                  : 'It is another manager’s turn.'}
            </p>
          ) : activeTeam && cost > activeTeam.points_remaining ? (
            <p className="selection-notice">
              This pick exceeds the current team’s remaining budget.
            </p>
          ) : activeTeam &&
            maxSpendable !== undefined &&
            maxSpendable !== null &&
            cost > maxSpendable ? (
            <p className="selection-notice">
              This pick would not leave enough points to reach the minimum roster size (
              {snapshot.league.min_roster_size ?? snapshot.league.roster_size} Pokémon).
            </p>
          ) : null}
          {snapshot && !isSpectator && (
            <button
              className={`button ${pickingForOther ? 'warning' : 'primary'} full-width`}
              disabled={!pickAllowed || draft.busy}
              onClick={async () => {
                if (pickingForOther) {
                  setConfirmPick(true)
                  return
                }
                if (await draft.draftAction('pick', selected.item.id, chargePoints)) {
                  setSelected(null)
                }
              }}
            >
              {draft.busy
                ? 'Submitting pick…'
                : pickingForOther && activeTeam
                  ? `Draft ${selected.item.species || selected.item.name} for ${teamName(activeTeam)}`
                  : `Draft ${selected.item.species || selected.item.name}`}
              <ArrowRight size={17} />
            </button>
          )}
          {snapshot && myTeam && !myDraftedIds.has(selected.item.id) && (
            <button
              type="button"
              className="button secondary full-width"
              disabled={
                planLocked ||
                (!replacingItem &&
                  !plannedIds.has(selected.item.id) &&
                  (selectedTaken || !canAddMorePlans))
              }
              onClick={() => {
                handleAddOrSwapPlan(selected.item.id)
              }}
            >
              {replacingItem && replacingItem.id !== selected.item.id ? (
                <>
                  <RefreshCw size={15} />
                  Replace {replacingItem.name} in draft plan
                </>
              ) : plannedIds.has(selected.item.id) ? (
                <>
                  <Trash2 size={15} />
                  Remove from draft plan
                </>
              ) : !canAddMorePlans ? (
                'All open roster slots are planned'
              ) : (
                <>
                  <Plus size={15} />
                  Add to draft plan ({selected.item.point_cost} pts)
                </>
              )}
            </button>
          )}
          {!isSpectator && (
            <>
              <button
                className="button text-button full-width"
                disabled={
                  draft.busy ||
                  favorites.busy ||
                  favorites.loading ||
                  !!favorites.readError ||
                  !favorites.state
                }
                onClick={() => {
                  const list = favorites.state
                  if (!list) return
                  const input = {
                    p_list: list.id,
                    p_revision: list.revision,
                    p_draftable: selected.item.id,
                  }
                  const saved = list.entries.some(
                    (entry) => entry.draftable_id === selected.item.id,
                  )
                  void favorites.run(() =>
                    saved ? api.removeFavoritesEntry(input) : api.addFavoritesEntry(input),
                  )
                }}
              >
                {favorites.state?.entries.some(
                  (entry) => entry.draftable_id === selected.item.id,
                ) ? (
                  <>
                    <Check size={15} />
                    Remove from {favorites.state.name}
                  </>
                ) : favorites.state ? (
                  `Save to ${favorites.state.name}`
                ) : (
                  'Create a favorites list in the catalog to save this Pokémon'
                )}
              </button>
              {favorites.error && (
                <p className="inline-error" role="alert">
                  {favorites.error}
                </p>
              )}
            </>
          )}
        </Modal>
      )}
      {selected && confirmPick && snapshot && (
        <Modal title="Are you sure?" onClose={() => setConfirmPick(false)}>
          <div className="commissioner-pick-warning" role="alert">
            <AlertTriangle size={18} />
            <div>
              <strong>
                You are picking on behalf of {activeTeam ? teamName(activeTeam) : 'another team'}
              </strong>
              <p>
                As league commissioner, you are about to draft{' '}
                <strong>{selected.item.species || selected.item.name}</strong> for{' '}
                <strong>
                  {activeTeam ? teamName(activeTeam) : 'another team'}
                  {activeManager ? ` (${activeManager.display_name})` : ''}
                </strong>
                , not your own team.
              </p>
            </div>
          </div>
          <div className="pick-summary is-proxy-pick">
            <span>
              Pokémon
              <strong>{selected.item.species || selected.item.name}</strong>
            </span>
            <span>
              Drafting for
              <strong>{activeTeam ? teamName(activeTeam) : '—'}</strong>
            </span>
            <span>
              Point cost
              <strong>{chargePoints ? `${cost} pts` : '0 pts (Waived)'}</strong>
            </span>
            <span>
              Points after pick
              <strong>{activeTeam ? activeTeam.points_remaining - cost : '—'}</strong>
            </span>
          </div>
          {pickChanged && (
            <p className="selection-notice">
              The draft has changed. Go back and select again to review the latest turn.
            </p>
          )}
          <div className="modal-actions">
            <button
              className="button secondary"
              disabled={draft.busy}
              onClick={() => setConfirmPick(false)}
            >
              <ArrowLeft size={15} />
              Go back
            </button>
            <button
              className="button warning"
              disabled={!pickAllowed || draft.busy}
              onClick={async () => {
                if (await draft.draftAction('pick', selected.item.id, chargePoints)) {
                  setConfirmPick(false)
                  setSelected(null)
                }
              }}
            >
              {draft.busy
                ? 'Submitting pick…'
                : `Yes, draft for ${activeTeam ? teamName(activeTeam) : 'team'}`}
              <ArrowRight size={15} />
            </button>
          </div>
        </Modal>
      )}
      {confirmRosterLock && snapshot && lockTargetTeam && (
        <Modal title="Finish drafting?" onClose={() => setConfirmRosterLock(null)}>
          {lockTargetTeam.points_remaining !== 0 ? (
            <div className="commissioner-pick-warning" role="alert">
              <AlertTriangle size={18} />
              <div>
                <strong>
                  {lockTargetTeam.points_remaining}{' '}
                  {lockTargetTeam.points_remaining === 1 ? 'point' : 'points'} still remaining!
                </strong>
                <p>
                  {lockTargetTeam.manager_user_id === session?.user.id
                    ? 'You still have '
                    : `${teamName(lockTargetTeam)} still has `}
                  <strong>{lockTargetTeam.points_remaining} unspent points</strong>. Finishing
                  drafting now will lock this roster and skip all remaining rounds unless the
                  commissioner unlocks it.
                </p>
              </div>
            </div>
          ) : (
            <p className="modal-description">
              Finishing drafting will lock {teamName(lockTargetTeam)}’s roster and skip all
              remaining rounds unless the commissioner unlocks it.
            </p>
          )}
          <div
            className={`pick-summary ${lockTargetTeam.points_remaining !== 0 ? 'is-proxy-pick' : ''}`}
          >
            <span>
              Team
              <strong>{teamName(lockTargetTeam)}</strong>
            </span>
            <span>
              Roster size
              <strong>
                {lockTargetPicks} / {snapshot.league.roster_size} Pokémon
              </strong>
            </span>
            <span>
              Points remaining
              <strong>{lockTargetTeam.points_remaining} pts</strong>
            </span>
          </div>
          {confirmRosterLock.revision !== snapshot.revision && (
            <p className="selection-notice">
              The draft changed. Close this window and review the latest state before continuing.
            </p>
          )}
          <div className="modal-actions">
            <button
              className="button secondary"
              disabled={draft.busy}
              onClick={() => setConfirmRosterLock(null)}
            >
              <ArrowLeft size={15} />
              Cancel
            </button>
            <button
              className={`button ${lockTargetTeam.points_remaining !== 0 ? 'warning' : 'primary'}`}
              disabled={
                draft.busy ||
                !lockTargetTeam.can_lock_roster ||
                confirmRosterLock.revision !== snapshot.revision
              }
              onClick={async () => {
                const succeeded = await draft.mutate(() =>
                  api.setTeamRosterLock({
                    p_league: snapshot.league_id,
                    p_revision: snapshot.revision,
                    p_team: lockTargetTeam.id,
                    p_locked: true,
                  }),
                )
                if (succeeded) setConfirmRosterLock(null)
              }}
            >
              {draft.busy ? 'Locking roster…' : 'Finish drafting'}
              <ArrowRight size={15} />
            </button>
          </div>
        </Modal>
      )}
      {confirmAction && snapshot && (
        <Modal
          title={confirmAction.kind === 'start' ? 'Start draft?' : 'Undo last pick?'}
          onClose={() => setConfirmAction(null)}
        >
          <p className="modal-description">
            {confirmAction.kind === 'start'
              ? `Start ${snapshot.league.name} with ${snapshot.teams.length} teams and ${snapshot.league.roster_size} Pokémon per roster. Only saved team details and draft order will be used. Team colors and draft settings will be locked, but team names can still change.`
              : 'The most recent active pick will be removed from its team and its original point cost refunded. The selection will stay in the draft history.'}
          </p>
          <p className="muted">
            {confirmAction.revision !== snapshot.revision
              ? 'The draft changed. Close this window and review the latest state before continuing.'
              : ''}
          </p>
          <div className="modal-actions">
            <button className="button secondary" onClick={() => setConfirmAction(null)}>
              <ArrowLeft size={15} />
              Cancel
            </button>
            <button
              className="button primary"
              disabled={
                draft.busy ||
                !can(confirmAction.kind) ||
                confirmAction.revision !== snapshot.revision
              }
              onClick={async () => {
                const kind = confirmAction.kind
                const succeeded = await draft.draftAction(kind)
                if (succeeded && kind === 'start') setView('draft')
                setConfirmAction(null)
              }}
            >
              {confirmAction.kind === 'start' ? 'Start draft' : 'Undo pick'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function CreateLeague({
  busy,
  error,
  onClose,
  onSubmit,
}: {
  busy: boolean
  error: string
  onClose: () => void
  onSubmit: (name: string, size: number, seconds: number, minSize?: number) => Promise<void>
}) {
  return (
    <Modal title="Create league" onClose={onClose}>
      <p className="modal-description">Teams and budgets can be configured after creation.</p>
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          void onSubmit(
            String(data.get('name')).trim(),
            Number(data.get('roster')),
            Number(data.get('seconds')),
            Number(data.get('min_roster')),
          )
        }}
      >
        <label className="field">
          League name
          <input
            name="name"
            placeholder="e.g. Indigo League"
            required
            maxLength={120}
            pattern=".*\S.*"
          />
        </label>
        <div className="form-grid">
          <label className="field">
            Minimum Pokémon per team
            <input name="min_roster" type="number" defaultValue={6} required min={6} max={12} />
          </label>
          <label className="field">
            Maximum Pokémon per team
            <input name="roster" type="number" defaultValue={10} required min={6} max={12} />
          </label>
          <label className="field">
            Seconds per pick
            <input name="seconds" type="number" defaultValue={90} required min={1} max={86400} />
          </label>
        </div>
        <button className="button primary full-width" disabled={busy}>
          {busy ? 'Creating league…' : 'Create league'}
          <ArrowRight size={16} />
        </button>
      </form>
    </Modal>
  )
}
