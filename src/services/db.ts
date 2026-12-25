import Dexie, { type EntityTable } from 'dexie'
import { fromSync, hashOf, trackChanges, type Change } from './changes.ts'
import { applyMealTimes, type MealStarts } from './mealTimes.ts'

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack']

export interface Macros {
  calories: number
  protein: number
  carbs: number
  fat: number
}

/** The vitamins and minerals kept for foods, in the order they show. */
export const MICROS = ['magnesium', 'potassium', 'calcium', 'iron', 'zinc', 'folate', 'vitaminA', 'vitaminB12', 'vitaminC', 'vitaminD', 'vitaminE', 'vitaminK'] as const
export type Micro = (typeof MICROS)[number]
/** mg, or mcg for folate and vitamins A, B12, D and K (see micros.ts). Only the ones the food has a number for; empty when it was looked up and has none. */
export type Micros = Partial<Record<Micro, number>>

/** The AI's estimate per 100 g, for the ones a food doesn't list, and the calories per 100 g it was made for. Kept apart, so a guess is never taken for a listed number. */
export interface MicrosGuess {
  kcal: number
  micros: Micros
}

export interface Per100g extends Macros {
  fiber?: number
  sugar?: number
  /** milligrams */
  sodium?: number
  micros?: Micros
}

export type FoodSource = 'user' | 'off' | 'usda' | 'ai' | 'label' | 'recipe'

/** A named amount of a food, such as "2 scoops" = 32.4 g. */
export interface ServingSize {
  label: string
  grams: number
}

/** Where an imported record came from, so the same file never adds it twice and an import can be undone. */
export interface Imported {
  /** what it was imported from, e.g. "cronometer" */
  imported?: string
  /** the same item in the same file always has the same key */
  importKey?: string
  /** which import added it */
  importId?: string
}

/** Who last changed a record, and when. */
export interface Stamped {
  updatedAt?: number
  /** the profile that made the change */
  updatedBy?: string
}

/** Food in the family library. The personal fields are one person's, kept in their own FoodHabit and added when read. */
export interface Food extends Stamped, Imported {
  id?: string
  name: string
  brand?: string
  barcode?: string
  per100g: Per100g
  microsGuess?: MicrosGuess
  defaultServingGrams: number
  /** named amounts kept from where the food came from */
  servings?: ServingSize[]
  /** USDA's id for the food, to fetch its common sizes */
  fdcId?: number
  /** the size I last logged this food in, such as "2 scoops"; personal */
  usualUnit?: string
  /** a recipe saved as a draft, because something is missing */
  draft?: boolean
  /** numbers that are only approximate, so a label scan would make them exact */
  checkLabel?: (keyof Per100g)[]
  source: FoodSource
  /** calories disagree with 4P+4C+9F by more than 20% */
  suspect?: boolean
  /** A food from a search stays on this device until someone uses it. */
  shared?: boolean
  lastUsedAt?: number
  /** how many times it has been logged */
  useCount?: number
  /** pinned to the top of My Foods */
  favorite?: boolean
  /** amount last logged when it differed from the default; used for one-tap logging */
  usualGrams?: number
  /** a different amount I keep choosing; it becomes usualGrams once chosen often enough */
  pendingGrams?: number
  pendingCount?: number
}

/** One person's own use of a food. */
export interface FoodHabit extends Stamped {
  foodId: string
  usualUnit?: string
  lastUsedAt?: number
  useCount?: number
  favorite?: boolean
  usualGrams?: number
  pendingGrams?: number
  pendingCount?: number
}

/** Copied from the food when logged, so editing a shared food never changes a diary. Known for some foods only. */
export interface Extras {
  fiber?: number
  sugar?: number
  /** milligrams */
  sodium?: number
  micros?: Micros
}

export interface Entry extends Macros, Extras, Stamped, Imported {
  id?: string
  /** local date, YYYY-MM-DD */
  date: string
  meal: Meal
  foodId?: string
  name: string
  grams: number
  createdAt: number
  /** shown instantly, still being refined in the background */
  pending?: boolean
  /** AI guess from a photo or text, not a measured value */
  estimate?: boolean
  /** "HH:MM" it was eaten. Older entries have none; their time comes from createdAt. */
  time?: string
  /** logged from the fasting drinks, so it never ends a fast or counts as a time I ate */
  fastingDrink?: boolean
  /** logged from my coach's meal plan: the day and meal, such as "2026-12-22 dinner" */
  fromPlan?: string
  /** logged together as one named meal, such as "Break-fast" or "Plate" */
  group?: string
  /** only on entries with no food behind them; the others use their food's */
  microsGuess?: MicrosGuess
}

export interface RecipeIngredient {
  text: string
  name: string
  grams: number
  foodId?: string
  /** numbers typed in by hand, for an ingredient with no food */
  macros?: Macros
}

export interface Recipe extends Stamped, Imported {
  id?: string
  name: string
  servings: number
  /** not finished yet: something is missing, so check it before trusting the numbers */
  draft?: boolean
  /** a plain note, such as what is missing */
  note?: string
  /** the whole recipe's weight */
  totalGrams?: number
  /** what the finished dish weighs, when that differs from the ingredients (cooking usually loses water) */
  cookedGrams?: number
  ingredients: RecipeIngredient[]
  perServing: Macros
  servingGrams: number
  sourceUrl?: string
  foodId?: string
}

export interface SavedMealItem extends Macros {
  foodId?: string
  name: string
  grams: number
}

/** A named group of foods (e.g. my usual breakfast) that can be logged in one tap. */
export interface SavedMeal extends Stamped, Imported {
  id?: string
  name: string
  /** the meal it is usually for, which decides when it is suggested */
  meal: Meal
  items: SavedMealItem[]
  createdAt: number
}

export type SummaryView = 'remaining' | 'eaten'

/**
 * One of my usual brands: the food I normally mean by a general word such as "bread", with my typical amount.
 * Private to me, like my diary.
 */
export interface UsualBrand {
  /** the general food, lower case, such as "bread" or "peanut butter" */
  key: string
  /** how it's shown, such as "Bread" */
  label: string
  /** other words for the same food, such as "pb" */
  aliases?: string[]
  foodId: string
  /** the food's name, such as "Whole wheat bread (Dave's)" */
  food: string
  /** my typical amount, only a starting guess */
  grams: number
  /** the amount in words, such as "2 slices" */
  amount: string
  /** the other one I pick about as often */
  second?: { foodId: string; food: string }
  /** set or changed by me, so a refresh only changes it if I accept that in the review */
  byHand?: boolean
  /** how many times I ate it in the month it was learned from */
  count?: number
}

/** One person's targets and choices. */
export interface ProfileSettings extends Macros, Stamped {
  id: 'main'
  /** my usual brands (see services/usualBrands.ts) */
  usualBrands?: UsualBrand[]
  /** true turns Usual brands off; on unless I turn it off */
  usualBrandsOff?: boolean
  /** when I last saved a review of my usual brands */
  usualBrandsReviewedAt?: number
  /** the monthly card on Today: hidden until this time, and how many Laters in a row */
  usualBrandsLater?: { until: number; count: number }
  /** false turns habit learning off; anything else means on */
  learning?: boolean
  /** suggestions I removed, e.g. "food:3", "combo:1+2", "meal:4" */
  hiddenSuggestions?: string[]
  /** my own meal start times; defaults live in mealTimes.ts */
  mealStarts?: Partial<MealStarts>
  /** my own meal end times */
  mealEnds?: Partial<MealStarts>
  /** what the calories card on Today shows */
  summaryView?: SummaryView
  /** false turns my nightly personal backup off; on unless I turn it off */
  personalBackup?: boolean
  /** optional daily targets; left out means no target */
  fiberTarget?: number
  sugarTarget?: number
  /** milligrams */
  sodiumTarget?: number
  /** who my vitamin and mineral goals are for; the weekly coach's answers, or label values, when left out */
  nutrientSex?: 'male' | 'female'
  nutrientAge?: '19' | '31' | '51' | '71'
  /** Today leads with my fast and how often I eat; off unless I turn it on */
  fastingMode?: boolean
  /** false: fasts only start and end when I tap the buttons */
  fastAuto?: boolean
  fastPlan?: PlanKind
  /** my usual eating window, "HH:MM" */
  eatFrom?: string
  eatTo?: string
  /** drinks that never end a fast */
  fastDrinks?: string[]
  /** up to 1 tbsp of cream in coffee doesn't end a fast */
  creamInCoffee?: boolean
  /** a check-in nudge every this many hours during a fast; 0 or missing is off */
  checkInHours?: number
  /** the salt and water tip shows after this many hours; 0 is off */
  saltTipHours?: number
  /** how many times a day I aim to eat, at most; 0 is no goal */
  eatTimesGoal?: number
  /** Fat fast mode: the guide's strict food list, and the fat share on Today; off unless I turn it on */
  fatFastMode?: boolean
  /** colored Eat, Go easy and Skip dots by foods in search and My Foods; off unless I turn it on */
  foodDots?: boolean
  /** how the app opens: the chat (the default) or the five Classic tabs */
  uiMode?: UiMode
  /** the weekly coach; off unless I set it up. Turning it off keeps the history. */
  coach?: CoachSettings
  /** how I see weight, for typed weights and the coach */
  weightUnit?: 'lb' | 'kg'
  /** what the body stats from my scale are worked out with; missing uses my coach answers */
  body?: { heightCm: number; bornYear: number; sex: CoachSex; athlete?: boolean }
}

export type CoachGoal = 'lose' | 'maintain' | 'gain' | 'reverse'
export type CoachSex = 'male' | 'female'
export type CoachActivity = 'desk' | 'walking' | 'feet' | 'very'
export type CoachStyle = 'balanced' | 'highProtein' | 'lowCarb' | 'keto' | 'lowFat' | 'plant'

/** My coach answers. Private per profile, like targets. */
export interface CoachSettings {
  on: boolean
  goal: CoachGoal
  /** lb a week, for Lose fat and Build muscle */
  pace: number
  heightCm: number
  age: number
  sex: CoachSex
  activity: CoachActivity
  style: CoachStyle
  /** 0 is Sunday */
  checkInDay: number
  /** a planned fast day: leave its calories out, or spread them over the week's eating days */
  fastDays?: 'out' | 'spread'
  /** on unless I turn it off: protein stays the same on bigger and smaller days */
  keepProtein?: boolean
  /** the day the coach was set up, YYYY-MM-DD */
  startedOn: string
}

export type UiMode = 'chat' | 'classic'

/** One food on a chat draft. The numbers come from My Foods or USDA, never from the AI. */
export interface DraftRow {
  /** the AI's name for it, and the amount it understood */
  name: string
  amount: number
  unit: string
  /** grams, worked out from the food's own sizes when it can be */
  grams: number
  foodId?: string
  /** the name of the food the numbers came from; missing when no numbers were found */
  food?: string
  macros?: Macros
  /** new or different since the last draft */
  changed?: boolean
  /** the version of this food I log most often */
  usual?: boolean
  /** no amount was said, so my usual amount was used */
  usualAmount?: boolean
  /** the numbers are an AI estimate */
  estimate?: boolean
  /** from a recipe that isn't finished yet (something is missing), so check its numbers */
  unfinished?: boolean
  /** the full name found nothing; this shorter name found the food */
  via?: string
  /** said by the AI: false when no amount was given */
  amountGiven?: boolean
  /** a general food ("bread") taken to be my usual brand; shown as "Assumed your usual: …" */
  assumed?: AssumedUsual
}

/** What "Assumed your usual" says, and the second choice to offer under Change. */
export interface AssumedUsual {
  /** "Bread" */
  label: string
  /** "Whole wheat bread (Dave's)" */
  food: string
  /** "2 slices" */
  amount: string
  second?: { foodId: string; food: string }
}

export interface ChatDraft {
  rows: DraftRow[]
  meal: Meal
  /** the photo it came from, kept on this device to look at again */
  photo?: string
  /** 'open' until it's logged, or until a newer draft takes its place */
  status: 'open' | 'replaced' | 'logged'
}

export interface ChatLogged {
  meal: Meal
  entryIds: string[]
  count: number
  calories: number
  undone?: boolean
}

/** One message in the chat. Kept on this device only, one conversation per day. */
export interface ChatMessage {
  id?: string
  /** local date, YYYY-MM-DD */
  date: string
  at: number
  from: 'me' | 'app'
  text?: string
  /** a small copy of a photo I sent, as a data URL */
  photo?: string
  draft?: ChatDraft
  logged?: ChatLogged
  /** a list of what I've eaten today */
  today?: boolean
  /** the day's first hello ("Good afternoon"); its name and numbers are filled in live when shown */
  greeting?: string
  /** buttons under the message: try a meal photo, or scan the label for this barcode */
  offer?: { photo?: boolean; label?: boolean; barcode?: string }
}

export type PlanKind = 'none' | '16:8' | '3x24' | '2x36' | 'alternate' | 'custom' | '12:12' | '3x36' | '3x42' | '2x48' | '1x72'
export type FastType = '16:8' | '18:6' | '20:4' | '24' | '36' | '42' | '48' | '72' | 'custom'

/** One fast: a start, a goal, and an end once it's over. */
export interface Fast extends Stamped {
  id?: string
  kind: 'fast'
  start: number
  goalHours: number
  type: FastType
  end?: number
  /** started by itself from my last food */
  auto?: boolean
  /** deleted: kept so an automatic fast isn't started again from the same food */
  removed?: boolean
}

export type Hunger = 0 | 1 | 2 | 3 | 4
export type Feeling = 'great' | 'focused' | 'tired' | 'headache' | 'cold' | 'irritable' | 'cramps' | 'dizzy'

/** How I felt during a fast. */
export interface CheckIn extends Stamped {
  id?: string
  kind: 'checkin'
  at: number
  fastId?: string
  /** minutes into the fast */
  into: number
  hunger: Hunger
  feelings: Feeling[]
}

/** Fasting drinks tapped on one day: name to count. */
export interface DrinkDay extends Stamped {
  id?: string
  kind: 'drinks'
  date: string
  counts: Record<string, number>
}

/** A fast planned for a week. */
export interface Planned {
  id: string
  /** local "YYYY-MM-DDTHH:MM" */
  start: string
  hours: number
  type: FastType
  /** the day it was planned on, before it was moved */
  movedFrom?: string
}

/** A week I changed by hand. Weeks without one follow my weekly plan. */
export interface PlanWeek extends Stamped {
  id?: string
  kind: 'week'
  /** the Monday, YYYY-MM-DD */
  monday: string
  fasts: Planned[]
}

/** The Prepare checklist, ticked for one upcoming fast. A new fast has a new key, so the ticks start again. */
export interface PrepTicks extends Stamped {
  id?: string
  kind: 'prep'
  /** which upcoming fast the ticks are for */
  key: string
  ticks: string[]
}

export type FastingRecord = Fast | CheckIn | DrinkDay | PlanWeek | PrepTicks

/**
 * A weight I typed in myself. Private like my diary: synced only to my own PIN devices, in my own backup, never sent to the AI.
 * Health Connect weight is never stored here or anywhere else.
 */
/** A vitamin pill I take, or one I took on a day (which keeps its own copy of the amounts). */
export interface PillRow extends Stamped {
  id?: string
  kind: 'pill' | 'taken'
  name: string
  /** what the amounts are for, as on the label, such as "2 gummies" */
  serving?: string
  micros: Micros
  at: number
  /** for one taken: which pill, and the local date, YYYY-MM-DD */
  pillId?: string
  date?: string
}

export interface TypedWeight extends Stamped {
  id?: string
  /** when I weighed in */
  at: number
  /** local date, YYYY-MM-DD */
  date: string
  kg: number
  /** body resistance from my Bluetooth scale; body fat and the rest are worked out from it when shown */
  ohms?: number
}

/** One weekly check-in, as the coach keeps it: the change and the reason, never a weight or a burn estimate. */
export interface CoachCheckIn extends Stamped {
  id?: string
  kind: 'checkin'
  /** local date, YYYY-MM-DD */
  date: string
  /** calories up or down; 0 for no change */
  change: number
  started?: boolean
  reason: string
  after: Macros
}

/** My plan for one coach week: how much bigger or smaller each upcoming day is. */
export interface CoachWeek extends Stamped {
  id?: string
  kind: 'week'
  /** the day the week begins (the check-in day) */
  date: string
  /** calories over (+) or under (-) an even day, by date */
  extra: Record<string, number>
}

export type CoachRow = CoachCheckIn | CoachWeek
/** How the fasting table stores any of them. */
export type FastingRow = Stamped & { id?: string; kind: FastingRecord['kind'] } & Record<string, unknown>

/** What belongs to this device. Never synced and never in a backup. */
export type HealthKind = 'food' | 'weight' | 'burned'

/** How this phone uses Health Connect. It belongs to the phone, so it never syncs. */
export interface HealthLink {
  /** the one person whose diary goes to Health Connect on this phone */
  ownerId: string
  share: HealthKind[]
  /** diary entries from this day on are sent */
  since: string
  /** imported history from this day on is sent too; only "Send the last 30 days" sets it */
  importedSince?: string
  lastSyncAt?: number
  weightUnit: 'lb' | 'kg'
  /** add burned calories to calories left */
  countBurned?: boolean
}

export interface Device {
  id: 'main'
  workerUrl?: string
  appSecret?: string
  /** when I last saved a backup file */
  lastBackupAt?: number
  /** when I tapped Later on the backup reminder */
  backupSnoozedAt?: number
  /** where the signed-in person's private data lives (their old profile's id once claimed) */
  profileId?: string
  /** this device's own login, given by the Worker after signing in with Google; only the Worker can check it */
  token?: string
  /** "google": the token is a Google-era login. Without it, a token is from the old PIN app (see oldToken). */
  signedIn?: 'google'
  /** the login this device had in the old PIN app, kept only as proof when claiming an old profile */
  oldToken?: string
  /** the Google account signed in here */
  account?: { name: string; email: string }
  /** the family this device's person is in, and whether they own it */
  family?: { id: string; name: string; isOwner: boolean; code?: string }
  /** old PIN profiles nobody has claimed yet */
  oldProfiles?: number
  /** my health coach, and the macros they set for me; from the Worker */
  healthCoach?: HealthCoach
  /** how many people I coach */
  clients?: number
  deviceId?: string
  /** from the old PIN app: set up with the app password */
  isMain?: boolean
  /** everyone in the family */
  people?: Person[]
  /** the person signed in here (one at a time); kept as a list for Health Connect */
  opened?: string[]
  /** from the old PIN app: sign-ins that ended when the browser closed */
  session?: string[]
  /** how far this device has read, for shared and each person */
  cursors?: Record<string, number>
  health?: HealthLink
  /** what the last import added, so it can be undone */
  lastImport?: ImportRecord
  /** unused search results were removed from this device (once, with the owner's OK) */
  searchLeftoversRemoved?: number
  /** every item ever imported here, so one deleted since isn't brought back by importing the same file again */
  importedKeys?: string[]
}

/** A person who coaches me (see services/coaching.ts). Not the weekly coach, which is a formula in the app. */
export interface HealthCoach {
  name: string
  since: number
  /** what they set; until they do, my own macros are used */
  targets?: Macros
  targetsAt?: number
  /** what they see of the weights I type in; everything when it doesn't say */
  weight?: WeightShare
  /** meals they planned for the days around today, by date */
  plans?: Record<string, DayPlan>
}

/** What my health coach sees of my weight: the weights, only how much it changed, or nothing. */
export type WeightShare = 'body' | 'all' | 'change' | 'none'

/** One day's meals, planned by a coach. */
export type DayPlan = Partial<Record<Meal, SavedMealItem[]>>

export interface ImportRecord {
  id: string
  at: number
  /** the person it was imported for */
  profileId: string
  /** plain words, e.g. "12 foods and 15 recipes" */
  summary: string
  added: { foods: string[]; recipes: string[]; meals: string[]; entries: string[] }
  /** the import keys of what was added */
  keys?: string[]
}

export interface Person {
  /** where their data lives, as written on records */
  id: string
  name: string
  /** from the old PIN app */
  isMain?: boolean
  isOwner?: boolean
  isMe?: boolean
  /** only the owner gets these, to remove someone */
  userId?: string
}

export type Settings = ProfileSettings & Omit<Device, 'id' | 'profileId'>

const DEVICE_SETTINGS = ['workerUrl', 'appSecret', 'lastBackupAt', 'backupSnoozedAt'] as const

export const FOOD_HABITS = ['lastUsedAt', 'useCount', 'favorite', 'usualGrams', 'pendingGrams', 'pendingCount', 'usualUnit'] as const

/** The same food added on two devices gets the same id, so it stays one food. */
export const foodIdFor = (f: Pick<Food, 'name' | 'brand' | 'barcode' | 'per100g'>): string => {
  const { calories, protein, carbs, fat } = f.per100g
  return `food-${hashOf([f.name, f.brand ?? '', f.barcode ?? '', calories, protein, carbs, fat].join('|').toLowerCase())}`
}

let lastStamp = 0

/** Unique everywhere, and sorted in the order records were made, even within one moment. */
function timeId(): string {
  lastStamp = Math.max(lastStamp + 1, Date.now())
  return `${lastStamp.toString(36).padStart(9, '0')}-${crypto.randomUUID()}`
}

const newId = (table: string, value: Record<string, unknown>): string => (table === 'foods' ? foodIdFor(value as unknown as Food) : timeId())

/** Foods from a search that nobody used, and entries waiting on the AI, stay on this device. */
const syncs = (table: string, v: Record<string, unknown>): boolean => {
  if (table === 'foods') return !!v.shared || (v.source !== 'off' && v.source !== 'usda')
  return !(table === 'entries' && v.pending)
}

let profileId: string | undefined

const newEntryListeners = new Set<(entry: Entry) => void>()
/** Run this for each food newly logged on this device (not from sync or an import). */
export function onNewEntry(run: (entry: Entry) => void): () => void {
  newEntryListeners.add(run)
  return () => newEntryListeners.delete(run)
}

/** The family's foods and recipes, and this device's own details. */
class SharedDB extends Dexie {
  foods!: EntityTable<Food, 'id'>
  recipes!: EntityTable<Recipe, 'id'>
  device!: EntityTable<Device, 'id'>
  outbox!: EntityTable<Change, 'key'>
  /** Which version of each entry Health Connect has. */
  healthSent!: EntityTable<{ entryId: string; version: number }, 'entryId'>

  constructor() {
    super('food-log-shared')
    this.version(1).stores({ foods: 'id, name, barcode, source', recipes: 'id, name', device: 'id', outbox: 'key' })
    this.version(2).stores({ healthSent: 'entryId' })
    trackChanges(this, { tables: ['foods', 'recipes'], who: () => profileId, newId, syncs })
  }
}

/** One person's private data, in a database of its own: no screen can reach anyone else's. */
class ProfileDB extends Dexie {
  entries!: EntityTable<Entry, 'id'>
  meals!: EntityTable<SavedMeal, 'id'>
  habits!: EntityTable<FoodHabit, 'foodId'>
  settings!: EntityTable<ProfileSettings, 'id'>
  /** fasts, check-ins, fasting drinks and changed weeks */
  fasting!: EntityTable<FastingRow, 'id'>
  /** weights I typed in myself */
  weights!: EntityTable<TypedWeight, 'id'>
  /** the coach's past check-ins and week plans */
  coach!: EntityTable<CoachRow, 'id'>
  /** vitamin pills, and the days I took them */
  pills!: EntityTable<PillRow, 'id'>
  /** the chat, kept on this device only: never synced and never in a backup */
  chat!: EntityTable<ChatMessage, 'id'>
  outbox!: EntityTable<Change, 'key'>

  constructor(id: string) {
    super(`food-log-profile-${id}`)
    this.version(1).stores({ entries: 'id, date, foodId, createdAt', meals: 'id, name', habits: 'foodId', settings: 'id', outbox: 'key' })
    this.version(2).stores({ fasting: 'id, kind, start, at, date, monday' })
    this.version(3).stores({ weights: 'id, at, date', coach: 'id, kind, date' })
    this.version(4).stores({ chat: 'id, date, at' })
    this.version(5).stores({ pills: 'id, kind, date' })
    trackChanges(this, { tables: ['entries', 'meals', 'habits', 'settings', 'fasting', 'weights', 'coach', 'pills'], who: () => profileId, newId, syncs })
    // New food logged on this device, so a running fast can ask whether to end.
    this.entries.hook('creating', function (_key, entry) {
      const trans = Dexie.currentTransaction?.idbtrans as { fromSync?: boolean } | undefined
      // Copies from a backup keep their old times, so only food logged just now counts.
      if (trans?.fromSync || entry.imported || !(entry.createdAt > Date.now() - 10 * 60_000)) return
      this.onsuccess = (id) => newEntryListeners.forEach((run) => run({ ...entry, id: String(id) }))
    })
  }
}

export const shared = new SharedDB()

let open: ProfileDB | undefined

/** The open person's database. */
export function privateDb(): ProfileDB {
  if (!open) throw new Error('No profile is open')
  return open
}

/** Switch to a person's data. */
export function openProfile(id: string): void {
  if (profileId === id) return
  open?.close()
  open = new ProfileDB(id)
  profileId = id
}

export const openProfileId = (): string | undefined => profileId

export function closeProfile(): void {
  open?.close()
  open = undefined
  profileId = undefined
}

/** Take a person's data off this device. Changes not sent yet stay, out of sight, until they sign in here again. */
export async function clearProfile(id: string): Promise<void> {
  const person = new ProfileDB(id)
  if (await person.outbox.count()) {
    await person.chat.clear()
    await person.transaction('rw', [person.entries, person.meals, person.habits, person.settings, person.fasting, person.weights, person.coach, person.pills], async () => {
      fromSync()
      await Promise.all([person.entries.clear(), person.meals.clear(), person.habits.clear(), person.settings.clear(), person.fasting.clear(), person.weights.clear(), person.coach.clear(), person.pills.clear()])
    })
    person.close()
  } else await person.delete()
}

/** Screens use one name for everything; private tables always mean the open person's. */
export const db = {
  get foods() {
    return shared.foods
  },
  get recipes() {
    return shared.recipes
  },
  get entries() {
    return privateDb().entries
  },
  get meals() {
    return privateDb().meals
  },
  get habits() {
    return privateDb().habits
  },
  get settings() {
    return privateDb().settings
  },
  get fasting() {
    return privateDb().fasting
  },
  get chat() {
    return privateDb().chat
  },
  get weights() {
    return privateDb().weights
  },
  get coach() {
    return privateDb().coach
  },
  get pills() {
    return privateDb().pills
  },
}

export const DEFAULT_SETTINGS: Settings = {
  id: 'main',
  calories: 2200,
  protein: 150,
  carbs: 220,
  fat: 70,
}

export async function getSettings(): Promise<Settings> {
  const [own, device] = await Promise.all([db.settings.get('main'), shared.device.get('main')])
  const settings: Settings = { ...DEFAULT_SETTINGS, ...own }
  for (const key of DEVICE_SETTINGS) if (device?.[key] !== undefined) Object.assign(settings, { [key]: device[key] })
  // Macros set by my health coach come first, and the app's weekly coach rests meanwhile. My own are kept underneath.
  const coach = device?.healthCoach
  if (coach) settings.healthCoach = coach
  if (coach?.targets) {
    const { calories, protein, carbs, fat } = coach.targets
    Object.assign(settings, { calories, protein, carbs, fat, coach: undefined })
  }
  applyMealTimes(settings.mealStarts, settings.mealEnds)
  return settings
}

export async function saveDevice(patch: Partial<Device>): Promise<void> {
  await shared.device.put({ ...(await shared.device.get('main')), ...patch, id: 'main' })
}

let settingsQueue: Promise<void> = Promise.resolve()

/** Saves one after another, so two quick changes never overwrite each other. */
export function saveSettings(patch: Partial<Settings>): Promise<void> {
  const run = settingsQueue.then(() => writeSettings(patch))
  settingsQueue = run.catch(() => undefined)
  return run
}

async function writeSettings(patch: Partial<Settings>): Promise<void> {
  const forDevice = Object.fromEntries(Object.entries(patch).filter(([k]) => (DEVICE_SETTINGS as readonly string[]).includes(k)))
  const forMe = Object.fromEntries(Object.entries(patch).filter(([k]) => !(DEVICE_SETTINGS as readonly string[]).includes(k)))
  if (Object.keys(forDevice).length) await saveDevice(forDevice)
  if (Object.keys(forMe).length) {
    const own: ProfileSettings = { calories: DEFAULT_SETTINGS.calories, protein: DEFAULT_SETTINGS.protein, carbs: DEFAULT_SETTINGS.carbs, fat: DEFAULT_SETTINGS.fat, ...(await db.settings.get('main')), ...forMe, id: 'main' }
    await db.settings.put(own)
  }
  await getSettings()
}
