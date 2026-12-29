import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
// Pass firestoreDatabaseId explicitly to target the provisioned Enterprise Firestore DB
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const OWNER_FIREBASE_EMAIL = 'aronoroy50255@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission denied on default-deny test doc confirms server reachability
    return true;
  }
}

export async function signInOwnerWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  if (
    cred.user.email?.toLowerCase() !== OWNER_FIREBASE_EMAIL ||
    !cred.user.emailVerified
  ) {
    await firebaseSignOut(auth);
    throw new Error('Only the verified site owner Google account can sync analytics to Firestore.');
  }
  const adminPath = `admins/${cred.user.uid}`;
  try {
    await setDoc(
      doc(db, 'admins', cred.user.uid),
      {
        uid: cred.user.uid,
        email: OWNER_FIREBASE_EMAIL,
        role: 'super_admin',
        createdAt: serverTimestamp(),
      },
      { merge: false }
    );
  } catch (err) {
    // Already existing admin doc is rejected on create with update:false; ignore only if already created
    const msg = err instanceof Error ? err.message : '';
    if (!msg.includes('already exists') && !msg.includes('permission-denied')) {
      handleFirestoreError(err, OperationType.WRITE, adminPath);
    }
  }
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  await firebaseSignOut(auth);
}

function safeId(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length >= 2 ? cleaned : fallback;
}

function safeStr(raw: unknown, maxLen: number): string {
  return String(raw ?? '').slice(0, maxLen);
}

export interface VisitorSyncPayload {
  visitors: Array<{
    visitorId: string;
    ipAddress?: string;
    deviceBrand?: string;
    deviceModel?: string;
    deviceType?: string;
    osName?: string;
    osVersion?: string;
    browserName?: string;
    browserVersion?: string;
    country?: string;
    countryCode?: string;
    city?: string;
    region?: string;
    isp?: string;
    totalVisits: number;
    totalPageViews: number;
    totalDownloads: number;
    totalShares?: number;
    isReturning: boolean;
  }>;
  blockedIps: Array<{
    id: string;
    ipAddress: string;
    reason: string;
  }>;
}

export async function syncVisitorIntelligenceToFirestore(
  payload: VisitorSyncPayload
): Promise<{ syncedVisitors: number; syncedBlockedIps: number }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.email?.toLowerCase() !== OWNER_FIREBASE_EMAIL) {
    throw new Error('Sign in with the verified owner Google account first.');
  }

  const allowedDeviceTypes = new Set(['Mobile', 'Desktop', 'Tablet', 'Smart TV', 'Unknown']);
  const visitorSlice = payload.visitors.slice(0, 200);
  const blockedSlice = payload.blockedIps.slice(0, 100);

  try {
    const batch = writeBatch(db);
    let syncedVisitors = 0;
    for (const v of visitorSlice) {
      const vid = safeId(v.visitorId, `vis_${syncedVisitors}`);
      const deviceType = allowedDeviceTypes.has(v.deviceType || '') ? v.deviceType : 'Unknown';
      batch.set(doc(db, 'visitors', vid), {
        visitorId: vid,
        ipAddress: safeStr(v.ipAddress || 'Unknown', 64),
        deviceBrand: safeStr(v.deviceBrand || 'Unknown', 80),
        deviceModel: safeStr(v.deviceModel || 'Unknown', 120),
        deviceType,
        osName: safeStr(v.osName || 'Unknown', 80),
        osVersion: safeStr(v.osVersion || 'Unknown', 64),
        browserName: safeStr(v.browserName || 'Unknown', 80),
        browserVersion: safeStr(v.browserVersion || 'Unknown', 64),
        country: safeStr(v.country || 'Unknown', 100),
        countryCode: safeStr(v.countryCode || '', 12),
        city: safeStr(v.city || 'Unknown', 120),
        region: safeStr(v.region || 'Unknown', 120),
        isp: safeStr(v.isp || 'Unknown', 160),
        totalVisits: Math.max(0, Math.min(10000000, Number(v.totalVisits) || 0)),
        totalPageViews: Math.max(0, Math.min(10000000, Number(v.totalPageViews) || 0)),
        totalDownloads: Math.max(0, Math.min(10000000, Number(v.totalDownloads) || 0)),
        totalShares: Math.max(0, Math.min(10000000, Number(v.totalShares) || 0)),
        isReturning: Boolean(v.isReturning),
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      syncedVisitors += 1;
    }

    let syncedBlockedIps = 0;
    for (const b of blockedSlice) {
      const ipId = safeId(b.id, `ip_${syncedBlockedIps}`);
      if (!b.ipAddress || b.ipAddress.length < 3) continue;
      batch.set(doc(db, 'blockedIps', ipId), {
        ipId,
        ipAddress: safeStr(b.ipAddress, 64),
        reason: safeStr(b.reason || 'Blocked by owner', 240),
        blockedByUid: user.uid,
        createdAt: serverTimestamp(),
      });
      syncedBlockedIps += 1;
    }

    await batch.commit();
    return { syncedVisitors, syncedBlockedIps };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'visitors');
  }
}
