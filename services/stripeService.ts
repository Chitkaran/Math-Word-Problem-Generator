import type { User as FirebaseUser } from 'firebase/auth';

export type PaidPlanId = 'teacher' | 'unlimited';

export interface StripeCheckoutResponse {
  url: string;
  sessionId: string;
  planId: PaidPlanId;
}

export interface StripeVerificationResponse {
  verified: boolean;
  plan: PaidPlanId;
  quotaLimit: number;
  sessionId: string;
  customerId?: string;
  subscriptionId?: string;
  subscriptionStatus?: string;
}

export interface StripePortalResponse {
  url: string;
}

async function getAuthHeaders(user: FirebaseUser): Promise<Record<string, string>> {
  const idToken = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`,
  };
}

export async function createStripeCheckoutSession(
  user: FirebaseUser,
  planId: PaidPlanId
): Promise<StripeCheckoutResponse> {
  const headers = await getAuthHeaders(user);
  const response = await fetch('/api/stripe/create-checkout-session', {
    method: 'POST',
    headers,
    body: JSON.stringify({ planId }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.url) {
    throw new Error(data?.error || 'Unable to start Stripe checkout.');
  }
  return data as StripeCheckoutResponse;
}

export async function verifyStripeCheckoutSession(
  user: FirebaseUser,
  sessionId: string
): Promise<StripeVerificationResponse> {
  const headers = await getAuthHeaders(user);
  const response = await fetch('/api/stripe/verify-checkout-session', {
    method: 'POST',
    headers,
    body: JSON.stringify({ sessionId }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.verified) {
    throw new Error(data?.error || 'Unable to verify Stripe payment.');
  }
  return data as StripeVerificationResponse;
}

export async function createStripePortalSession(
  user: FirebaseUser,
  customerId?: string
): Promise<StripePortalResponse> {
  const headers = await getAuthHeaders(user);
  const response = await fetch('/api/stripe/create-portal-session', {
    method: 'POST',
    headers,
    body: JSON.stringify({ customerId }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.url) {
    throw new Error(data?.error || 'Unable to open Stripe billing portal.');
  }
  return data as StripePortalResponse;
}
