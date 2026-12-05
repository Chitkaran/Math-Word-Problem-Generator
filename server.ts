import express, { Request, Response, NextFunction } from "express";
import fs from "fs";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import Stripe from "stripe";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";

interface AuthenticatedRequest extends Request {
  authUser?: {
    uid: string;
    email: string | null;
  };
}

type PaidPlanId = "teacher" | "unlimited";

interface PaidPlanConfig {
  id: PaidPlanId;
  name: string;
  description: string;
  unitAmountCad: number;
  quotaLimit: number;
  envPriceIdKey: string;
}

const PAID_PLANS: Record<PaidPlanId, PaidPlanConfig> = {
  teacher: {
    id: "teacher",
    name: "The Teacher Plan — Math Word Problem Generator",
    description: "60 Generations every month, low monthly quota restriction, very fast streaming generation speed, and unlimited cloud worksheet storage.",
    unitAmountCad: 999, // C$9.99/month
    quotaLimit: 60,
    envPriceIdKey: "STRIPE_TEACHER_PRICE_ID",
  },
  unlimited: {
    id: "unlimited",
    name: "Unlimited Pro — Math Word Problem Generator",
    description: "Unlimited math word problem generations every month with priority streaming and unlimited cloud worksheet storage.",
    unitAmountCad: 1999, // C$19.99/month
    quotaLimit: 999999,
    envPriceIdKey: "STRIPE_PRO_PRICE_ID",
  },
};

function getFirebaseProjectId(): string | null {
  try {
    const cfgPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (!fs.existsSync(cfgPath)) return null;
    const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    if (!cfg?.projectId || cfg.projectId === "remixed-project-id") return null;
    return String(cfg.projectId);
  } catch {
    return null;
  }
}

function getVerifiedAdminAuth() {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error("Firebase project is not configured.");
  }
  const adminApp = getApps().length ? getApp() : initializeApp({ projectId });
  return getAdminAuth(adminApp);
}

function getStripeClient(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) return null;
  return new Stripe(secretKey);
}

function getTrustedBaseUrl(req: Request): string {
  const envAppUrl = process.env.APP_URL?.trim();
  if (envAppUrl) {
    try {
      const parsed = new URL(envAppUrl);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {
      // fall back to request host
    }
  }

  const rawProto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim().toLowerCase();
  const protocol = rawProto === "https" || req.secure ? "https" : "http";
  const rawHost = ((req.headers["x-forwarded-host"] as string | undefined) || req.get("host") || "").split(",")[0]?.trim();

  if (!rawHost || /[^a-zA-Z0-9.:-]/.test(rawHost)) {
    return "http://localhost:3000";
  }

  const parsed = new URL(`${protocol}://${rawHost}`);
  return parsed.origin;
}

async function requireFirebaseAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or invalid authorization token." });
    return;
  }

  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken) {
    res.status(401).json({ error: "Missing authorization token." });
    return;
  }

  try {
    const decoded = await getVerifiedAdminAuth().verifyIdToken(idToken);
    req.authUser = {
      uid: decoded.uid,
      email: decoded.email || null,
    };
    next();
  } catch (err: any) {
    console.error("Firebase ID token verification failed:", err?.message || err);
    res.status(401).json({ error: "Authentication failed. Please sign in again." });
  }
}

// Schema for structured word problems output
const problemDetailSchema = {
  type: Type.OBJECT,
  properties: {
    problemText: { type: Type.STRING, description: "The core, student-friendly word problem." },
    stepByStepHints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "An array of strings, with each string being a distinct step to guide the student. Omit or leave empty if not requested."
    },
    workspacePrompt: { type: Type.STRING, description: "A generic prompt for students to show their mathematical thinking." },
  },
  required: ['problemText', 'workspacePrompt']
};

const teacherKeyDetailSchema = {
  type: Type.OBJECT,
  properties: {
    completeSolution: { type: Type.STRING, description: "A complete solution to the problem." },
    multipleStrategies: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Suggestions for multiple strategies to solve the problem." },
    commonMisconceptions: { type: Type.ARRAY, items: { type: Type.STRING }, description: "A list of common misconceptions students might have." },
    successCriteria: { type: Type.ARRAY, items: { type: Type.STRING }, description: "A list of success criteria for assessment." },
  },
  required: ['completeSolution', 'multipleStrategies', 'commonMisconceptions', 'successCriteria']
};

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    studentWorksheet: {
      type: Type.OBJECT,
      properties: {
        scaffolded: { type: Type.ARRAY, items: problemDetailSchema },
        onLevel: { type: Type.ARRAY, items: problemDetailSchema },
        challenge: { type: Type.ARRAY, items: problemDetailSchema },
      },
    },
    teacherKey: {
      type: Type.OBJECT,
      properties: {
        scaffolded: { type: Type.ARRAY, items: teacherKeyDetailSchema },
        onLevel: { type: Type.ARRAY, items: teacherKeyDetailSchema },
        challenge: { type: Type.ARRAY, items: teacherKeyDetailSchema },
      },
    }
  },
  required: ['studentWorksheet', 'teacherKey']
};

async function startServer() {
  const app = express();
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

  app.set("trust proxy", 1);

  // Basic middleware
  app.use(express.json());

  // Health check endpoint
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // Create Stripe Checkout Session based on user-selected plan ('teacher' C$9.99/mo or 'unlimited' C$19.99/mo)
  app.post("/api/stripe/create-checkout-session", requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const stripe = getStripeClient();
    if (!stripe) {
      res.status(503).json({
        error: "Stripe checkout is not configured yet. Please add STRIPE_SECRET_KEY to your server environment variables.",
      });
      return;
    }

    const rawPlanId = req.body?.planId;
    if (rawPlanId !== "teacher" && rawPlanId !== "unlimited") {
      res.status(400).json({ error: "Please select a valid plan ('teacher' or 'unlimited')." });
      return;
    }

    const planConfig = PAID_PLANS[rawPlanId as PaidPlanId];
    const authUser = req.authUser!;

    try {
      const baseUrl = getTrustedBaseUrl(req);
      const envPriceId =
        process.env[planConfig.envPriceIdKey]?.trim() ||
        (planConfig.id === "unlimited" ? process.env.STRIPE_PRICE_ID?.trim() : undefined);

      const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = envPriceId
        ? [{ price: envPriceId, quantity: 1 }]
        : [
            {
              price_data: {
                currency: "cad",
                product_data: {
                  name: planConfig.name,
                  description: planConfig.description,
                },
                unit_amount: planConfig.unitAmountCad,
                recurring: {
                  interval: "month",
                },
              },
              quantity: 1,
            },
          ];

      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        line_items: lineItems,
        customer_email: authUser.email || undefined,
        client_reference_id: authUser.uid,
        metadata: {
          firebaseUid: authUser.uid,
          firebaseEmail: authUser.email || "",
          selectedPlan: planConfig.id,
          quotaLimit: String(planConfig.quotaLimit),
        },
        subscription_data: {
          metadata: {
            firebaseUid: authUser.uid,
            firebaseEmail: authUser.email || "",
            selectedPlan: planConfig.id,
            quotaLimit: String(planConfig.quotaLimit),
          },
        },
        allow_promotion_codes: true,
        success_url: `${baseUrl}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${baseUrl}/?checkout=cancel`,
      });

      if (!session.url) {
        res.status(500).json({ error: "Stripe did not return a checkout URL." });
        return;
      }

      res.json({ url: session.url, sessionId: session.id, planId: planConfig.id });
    } catch (error: any) {
      console.error("Error creating Stripe checkout session:", error);
      res.status(500).json({
        error: error?.message || "Failed to start Stripe checkout. Please try again.",
      });
    }
  });

  // Verify Stripe Checkout Session when user returns from Stripe
  app.post("/api/stripe/verify-checkout-session", requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const stripe = getStripeClient();
    if (!stripe) {
      res.status(503).json({
        error: "Stripe is not configured on the server.",
      });
      return;
    }

    const authUser = req.authUser!;
    const rawSessionId = req.body?.sessionId;
    if (typeof rawSessionId !== "string" || !/^cs_[a-zA-Z0-9_]+$/.test(rawSessionId) || rawSessionId.length > 200) {
      res.status(400).json({ error: "Invalid Stripe checkout session ID." });
      return;
    }

    try {
      const session = await stripe.checkout.sessions.retrieve(rawSessionId, {
        expand: ["subscription"],
      });

      const ownerUid = session.client_reference_id || session.metadata?.firebaseUid;
      if (!ownerUid || ownerUid !== authUser.uid) {
        res.status(403).json({ error: "This payment session does not belong to the signed-in account." });
        return;
      }

      const isPaid =
        session.status === "complete" &&
        (session.payment_status === "paid" || session.payment_status === "no_payment_required");

      if (!isPaid) {
        res.status(402).json({ error: "Stripe payment has not been completed yet." });
        return;
      }

      const metaPlan = session.metadata?.selectedPlan;
      let resolvedPlan: PaidPlanConfig;
      if (metaPlan === "teacher" || metaPlan === "unlimited") {
        resolvedPlan = PAID_PLANS[metaPlan];
      } else if (session.amount_total === PAID_PLANS.teacher.unitAmountCad) {
        resolvedPlan = PAID_PLANS.teacher;
      } else {
        resolvedPlan = PAID_PLANS.unlimited;
      }

      const customerId =
        typeof session.customer === "string"
          ? session.customer
          : session.customer?.id || undefined;
      const subscriptionObj =
        typeof session.subscription === "object" && session.subscription !== null
          ? session.subscription
          : null;
      const subscriptionId =
        typeof session.subscription === "string"
          ? session.subscription
          : subscriptionObj?.id || undefined;
      const subscriptionStatus = subscriptionObj?.status || "active";

      res.json({
        verified: true,
        plan: resolvedPlan.id,
        quotaLimit: resolvedPlan.quotaLimit,
        sessionId: session.id,
        customerId,
        subscriptionId,
        subscriptionStatus,
      });
    } catch (error: any) {
      console.error("Error verifying Stripe checkout session:", error);
      res.status(500).json({
        error: error?.message || "Failed to verify Stripe payment session.",
      });
    }
  });

  // Create Stripe Customer Billing Portal Session for managing/cancelling subscription
  app.post("/api/stripe/create-portal-session", requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const stripe = getStripeClient();
    if (!stripe) {
      res.status(503).json({
        error: "Stripe is not configured on the server.",
      });
      return;
    }

    const authUser = req.authUser!;
    const rawCustomerId = req.body?.customerId;

    try {
      let verifiedCustomerId: string | null = null;

      if (typeof rawCustomerId === "string" && /^cus_[a-zA-Z0-9]+$/.test(rawCustomerId)) {
        const retrieved = await stripe.customers.retrieve(rawCustomerId);
        if (!("deleted" in retrieved && retrieved.deleted === true)) {
          const customer = retrieved as Stripe.Customer;
          const matchesUid = customer.metadata?.firebaseUid === authUser.uid;
          const matchesEmail =
            Boolean(authUser.email) &&
            Boolean(customer.email) &&
            customer.email!.toLowerCase() === authUser.email!.toLowerCase();
          if (matchesUid || matchesEmail) {
            verifiedCustomerId = customer.id;
          }
        }
      }

      if (!verifiedCustomerId && authUser.email) {
        const customers = await stripe.customers.list({
          email: authUser.email,
          limit: 5,
        });
        const match = customers.data.find(
          (c) => c.metadata?.firebaseUid === authUser.uid || c.email?.toLowerCase() === authUser.email?.toLowerCase()
        );
        if (match) {
          verifiedCustomerId = match.id;
        }
      }

      if (!verifiedCustomerId) {
        res.status(404).json({ error: "No Stripe billing customer record found for this account." });
        return;
      }

      const baseUrl = getTrustedBaseUrl(req);
      const portalSession = await stripe.billingPortal.sessions.create({
        customer: verifiedCustomerId,
        return_url: `${baseUrl}/?portal=returned`,
      });

      res.json({ url: portalSession.url });
    } catch (error: any) {
      console.error("Error creating Stripe billing portal session:", error);
      res.status(500).json({
        error: error?.message || "Failed to open Stripe billing portal.",
      });
    }
  });

  // Server-side Gemini API Word Problem Generator
  app.post("/api/generate-problems", async (req, res) => {
    const settings = req.body;
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      res.status(500).json({
        error: "GEMINI_API_KEY is not configured on the server. Please check your environment variables."
      });
      return;
    }

    const selectedLevels = Object.entries(settings.differentiation || {})
      .filter(([, value]) => value)
      .map(([key]) => key);

    if (selectedLevels.length === 0) {
      res.status(400).json({ error: "Please select at least one differentiation level." });
      return;
    }

    const numQuestions = settings.numberOfQuestions || 5;
    const prompt = `
    You are an expert curriculum designer and math teacher specializing in creating differentiated, inclusive, and curriculum-aligned math word problems for K-12 students. Your response will be a JSON object containing a student worksheet and a teacher key.

    **Primary Objective:** Generate exactly ${numQuestions} unique math word problems for EACH of the following differentiation levels: ${selectedLevels.join(', ')}.
    
    **CRITICAL REQUIREMENTS:**
    1.  **Exact Count:** You MUST generate exactly ${numQuestions} problems for EACH level requested. 
        - If 'scaffolded' is requested, generate ${numQuestions} scaffolded problems.
        - If 'onLevel' is requested, generate ${numQuestions} on-level problems.
        - If 'challenge' is requested, generate ${numQuestions} challenge problems.
    2.  **No Skipping:** Do NOT skip any level. If 3 levels are selected and ${numQuestions} is 10, you MUST return a total of 30 problems (10 per level).
    3.  **Unique Content:** Every problem must be unique, even across levels.

    **Generation Criteria:**
    - Math Concept: ${settings.mathConcept || 'General Math'}
    - Topic / Strand: ${settings.mathStrand || 'Numbers & Operations'}
    - Grade Level: ${settings.gradeLevel || '6'}
    - Context/Theme: ${settings.context || 'Real Life'}

    **Output Structure:**
    Your response MUST be a single JSON object matching the provided schema. For each problem generated, you must provide:
    1.  'studentWorksheet' content: student-friendly problem text, optional step-by-step hints, and a workspace prompt.
    2.  'teacherKey' content: a complete solution, multiple strategies, common misconceptions, and success criteria.

    Ensure all content is inclusive, classroom-appropriate, and aligns with Universal Design for Learning (UDL) principles.
    `;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });

    try {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Transfer-Encoding', 'chunked');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();

      let stream;
      try {
        stream = await ai.models.generateContentStream({
          model: 'gemini-2.5-flash',
          contents: prompt,
          config: {
            temperature: 0.7,
            responseMimeType: "application/json",
            responseSchema: responseSchema,
          }
        });
      } catch (err: any) {
        console.warn('gemini-2.5-flash stream failed, attempting gemini-3-flash-preview fallback:', err?.message);
        stream = await ai.models.generateContentStream({
          model: 'gemini-3-flash-preview',
          contents: prompt,
          config: {
            temperature: 0.7,
            responseMimeType: "application/json",
            responseSchema: responseSchema,
          }
        });
      }

      for await (const chunk of stream) {
        const text = chunk.text;
        if (text) {
          res.write(text);
        }
      }
      res.end();
    } catch (error: any) {
      console.error("Error generating word problems on server:", error);
      if (!res.headersSent) {
        res.status(500).json({ error: error?.message || "Failed to generate word problems. Please try again." });
      } else {
        res.end();
      }
    }
  });

  // Vite middleware for development vs static serve for production
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, host: "0.0.0.0" },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));

    // Express v5 uses '*all' instead of '*' for wildcard routing
    app.get("*all", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
