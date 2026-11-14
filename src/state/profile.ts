import { Store } from './store';
import { NO_UPGRADES, type Upgrades } from '../vehicle/CarSpec';
import { getCar, CAR_IDS, RETIRED_CARS } from '../vehicle/CarCatalog';
import { getLivery, migrateLiveryId } from '../models/Liveries';

/** Player wallet and garage, shared by every game mode. Saved on this device. */
export interface Profile {
  credits: number;
  lifetimeEarned: number;
  ownedCars: string[];
  selectedCar: string;
  ownedLiveries: string[];
  /** Upgrades bought for each car. */
  upgrades: Record<string, Upgrades>;
  /** Set once older saves (career wallet, chosen livery) have been folded in. */
  migrated: boolean;
  /** save format version */
  version?: number;
  /** credits refunded by the last migration (shown once) */
  lastRefund?: number;
}

export const STARTING_CREDITS = 50_000;
export const UPGRADE_COST = [0, 40_000, 90_000, 160_000];

export const profileStore = new Store<Profile>(
  {
    credits: STARTING_CREDITS,
    lifetimeEarned: 0,
    ownedCars: ['vf26'],
    selectedCar: 'vf26',
    ownedLiveries: ['velocity'],
    upgrades: {},
    migrated: false,
    version: 2,
  },
  'velocity.profile.v1',
);

export function carUpgrades(carId: string): Upgrades {
  return profileStore.get().upgrades[carId] ?? NO_UPGRADES;
}

export function addCredits(amount: number) {
  if (amount <= 0) return;
  profileStore.set((p) => ({ credits: p.credits + amount, lifetimeEarned: p.lifetimeEarned + amount }));
}

export function buyCar(id: string): boolean {
  const p = profileStore.get();
  const car = getCar(id);
  if (p.ownedCars.includes(id) || p.credits < car.price) return false;
  profileStore.set({ credits: p.credits - car.price, ownedCars: [...p.ownedCars, id], selectedCar: id });
  return true;
}

export function selectCar(id: string) {
  if (profileStore.get().ownedCars.includes(id)) profileStore.set({ selectedCar: id });
}

export function buyLivery(id: string): boolean {
  const p = profileStore.get();
  const l = getLivery(id);
  if (p.ownedLiveries.includes(id) || p.credits < l.price) return false;
  profileStore.set({ credits: p.credits - l.price, ownedLiveries: [...p.ownedLiveries, id] });
  return true;
}

export function grantLivery(id: string) {
  const p = profileStore.get();
  if (!p.ownedLiveries.includes(id)) profileStore.set({ ownedLiveries: [...p.ownedLiveries, id] });
}

export function buyUpgrade(carId: string, key: keyof Upgrades): boolean {
  const p = profileStore.get();
  const cur = p.upgrades[carId] ?? NO_UPGRADES;
  const level = cur[key];
  if (level >= 3 || !p.ownedCars.includes(carId)) return false;
  const cost = UPGRADE_COST[level + 1];
  if (p.credits < cost) return false;
  profileStore.set({ credits: p.credits - cost, upgrades: { ...p.upgrades, [carId]: { ...cur, [key]: level + 1 } } });
  return true;
}

/**
 * v2 (car line-up change): refund cars that were removed from the game, plus
 * any upgrades bought for them, and move old livery ids to the new designs.
 * Returns the (possibly renamed) currently equipped livery id.
 */
export function migrateProfileV2(currentLivery: string): string {
  const p = profileStore.get();
  const liv = migrateLiveryId(currentLivery);
  if ((p.version ?? 1) >= 2) return liv;
  let refund = 0;
  const upgrades = { ...p.upgrades };
  for (const id of p.ownedCars) {
    if (CAR_IDS.includes(id)) continue;
    refund += RETIRED_CARS[id] ?? 0;
    const up = upgrades[id];
    if (up) for (const level of Object.values(up)) for (let l = 1; l <= level; l++) refund += UPGRADE_COST[l];
    delete upgrades[id];
  }
  const ownedCars = p.ownedCars.filter((id) => CAR_IDS.includes(id));
  profileStore.set({
    credits: p.credits + refund,
    ownedCars: ownedCars.length ? ownedCars : ['vf26'],
    selectedCar: CAR_IDS.includes(p.selectedCar) ? p.selectedCar : 'vf26',
    ownedLiveries: [...new Set(p.ownedLiveries.map(migrateLiveryId))],
    upgrades,
    version: 2,
    lastRefund: refund,
  });
  return liv;
}

/** Folds data from older saves into the profile (once). */
export function migrateProfile(oldCareer: { credits?: number; upgrades?: Upgrades; teamId?: string; active?: boolean } | null, currentLivery: string) {
  const p = profileStore.get();
  if (p.migrated) return;
  const owned = new Set(p.ownedLiveries);
  owned.add(currentLivery);
  if (oldCareer?.active && oldCareer.teamId) owned.add(oldCareer.teamId);
  const upgrades = { ...p.upgrades };
  if (oldCareer?.upgrades && Object.values(oldCareer.upgrades).some((v) => v > 0)) upgrades.vf26 = oldCareer.upgrades;
  profileStore.set({
    credits: p.credits + Math.max(0, oldCareer?.credits ?? 0),
    ownedLiveries: [...owned],
    upgrades,
    migrated: true,
  });
}
