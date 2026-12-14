import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Linking, Platform } from 'react-native';
import Purchases, {
  PURCHASES_ERROR_CODE,
  type PurchasesError,
  type PurchasesPackage,
} from 'react-native-purchases';

import { getAllowance } from '@/lib/allowance';

/**
 * Premium subscriptions through RevenueCat (Apple in-app purchases).
 *
 * The app only starts a purchase. RevenueCat then tells our server (the
 * revenuecat-webhook Edge Function), and the server switches Premium on. So the
 * app never decides on its own who has Premium.
 *
 * In Expo Go, RevenueCat runs in "browser mode" with a test_ key: purchases are
 * simulated. Real App Store purchases need a development or TestFlight build and
 * the appl_ key.
 */
const apiKey = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;

/** The RevenueCat offering with the monthly and yearly packages. */
const OFFERING = 'default';

/** Apple's standard licence agreement, which Apple requires us to link to. */
export const TERMS_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
/** Set once the privacy policy is published. */
export const PRIVACY_URL = '';

/**
 * RevenueCat deliberately crashes a real (release) app that uses a test_ key, so
 * a TestFlight or App Store build only turns payments on with the appl_ key.
 * In Expo Go and while developing, the test_ key is fine.
 */
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const keyFitsThisBuild = !!apiKey && (__DEV__ || inExpoGo || !apiKey.startsWith('test_'));

if (apiKey && !keyFitsThisBuild) {
  console.warn('RevenueCat: a test_ key in a release build. Set the appl_ key in EAS. Payments are off.');
}

export const paymentsReady = Platform.OS === 'ios' && keyFitsThisBuild;

let configuredFor: string | null = null;

/** Connect RevenueCat to this signed-in user, so a purchase belongs to their account. */
export async function connectPurchases(userId: string): Promise<boolean> {
  if (!paymentsReady) return false;
  if (configuredFor === userId) return true;
  if (configuredFor === null) {
    Purchases.configure({ apiKey: apiKey!, appUserID: userId });
  } else {
    await Purchases.logIn(userId);
  }
  configuredFor = userId;
  return true;
}

/** Forget the user in RevenueCat when they sign out. */
export async function disconnectPurchases() {
  if (configuredFor === null) return;
  configuredFor = null;
  await Purchases.logOut().catch(() => {});
}

export type Plans = { monthly: PurchasesPackage | null; yearly: PurchasesPackage | null };

/** The monthly and yearly plans with the user's local prices from Apple. */
export async function loadPlans(userId: string): Promise<Plans | null> {
  if (!(await connectPurchases(userId))) return null;
  const offerings = await Purchases.getOfferings();
  const offering = offerings.all[OFFERING] ?? offerings.current;
  if (!offering) return null;
  return { monthly: offering.monthly, yearly: offering.annual };
}

const cancelled = (e: unknown) =>
  (e as PurchasesError)?.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR;

/**
 * After a purchase or restore, wait until our server has switched Premium on.
 * RevenueCat usually tells the server within a few seconds.
 */
async function waitForPremium(tries = 10): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    const a = await getAllowance();
    if (a?.plan === 'premium') return true;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

export type BuyResult = 'premium' | 'pending' | 'cancelled';

/** Buy a plan. 'pending' = paid, but the server hasn't switched Premium on yet. */
export async function buy(pkg: PurchasesPackage): Promise<BuyResult> {
  try {
    await Purchases.purchasePackage(pkg);
  } catch (e) {
    if (cancelled(e)) return 'cancelled';
    throw e;
  }
  return (await waitForPremium()) ? 'premium' : 'pending';
}

/** Restore purchases. Returns whether there was a Premium subscription to restore. */
export async function restore(): Promise<'premium' | 'pending' | 'none'> {
  const info = await Purchases.restorePurchases();
  if (!info.entitlements.active.premium) return 'none';
  return (await waitForPremium()) ? 'premium' : 'pending';
}

/** Apple's page where people change or cancel their subscription. */
export function manageSubscription() {
  return Linking.openURL('https://apps.apple.com/account/subscriptions');
}
