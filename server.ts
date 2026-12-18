import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const GEMINI_MODEL = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured. Check your Settings > Secrets panel.');
    (err as Error & { status?: number }).status = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function extractApiError(err: unknown): { status: number; message: string } {
  if (err && typeof err === 'object') {
    const anyErr = err as { status?: number; message?: string };
    const status = typeof anyErr.status === 'number' && anyErr.status >= 400 && anyErr.status < 600 ? anyErr.status : 500;
    const msg = anyErr.message || 'AI request failed.';
    return { status, message: msg };
  }
  return { status: 500, message: 'Unexpected AI service error.' };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'HisabKitab.AI' });
  });

  /**
   * AI Agent: Personalised Customer Problem Intake Form + Priority Detection (Smart Feature 1)
   */
  app.post('/api/ai/personalised-intake', async (req, res) => {
    try {
      const {
        businessName = 'Our Business',
        industryTemplate = 'kirana',
        customerName = 'Customer',
        source = 'WHATSAPP',
        initialContext = '',
        estimatedValueRupees = 0,
      } = (req.body || {}) as Record<string, unknown>;

      const ai = getGeminiClient();

      const prompt = [
        `Business: ${String(businessName)} (Industry template: ${String(industryTemplate)})`,
        `Customer / Lead Name: ${String(customerName)}`,
        `Channel Source: ${String(source)}`,
        `Initial Inquiry / Context: ${String(initialContext || 'General inquiry, problem details not yet captured')}`,
        `Estimated Deal Value (INR): ₹${Number(estimatedValueRupees) || 0}`,
        '',
        'Task:',
        '1. Detect Lead Priority (URGENT, HIGH, MEDIUM, or LOW) and score 0-100 based on urgency, problem clarity, commercial intent, and estimated INR value.',
        '2. Draft a concise, respectful personalised message inviting the customer to answer a short diagnostic intake form so the business can resolve their exact issue quickly.',
        '3. Generate 4 to 5 sharp, industry-specific diagnostic questions tailored to their problem and business type.',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: prompt,
        system_instruction:
          'You are the Lead Intake & Priority Agent for HisabKitab.AI, an Indian small business CRM. Use crisp, practical Indian business English. Never promise discounts or confirm pricing commitments automatically; human staff will review before sending.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              priority: {
                type: 'string',
                enum: ['URGENT', 'HIGH', 'MEDIUM', 'LOW'],
                description: 'Lead priority tier.',
              },
              priorityScore: {
                type: 'integer',
                description: 'Numeric lead priority score between 0 and 100.',
              },
              priorityReason: {
                type: 'string',
                description: 'Concise 1-2 sentence rationale for the assigned priority.',
              },
              formTitle: {
                type: 'string',
                description: 'Short personalised title for the customer problem intake form.',
              },
              introMessage: {
                type: 'string',
                description: 'Personalised outreach message inviting the customer to fill the diagnostic intake form.',
              },
              intakeQuestions: {
                type: 'array',
                items: { type: 'string' },
                description: '4 to 5 personalised diagnostic questions to uncover the customer problem.',
              },
            },
            required: ['priority', 'priorityScore', 'priorityReason', 'formTitle', 'introMessage', 'intakeQuestions'],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: 'Model returned an empty response. Please try again.' });
        return;
      }
      const parsed = JSON.parse(raw) as {
        priority: 'URGENT' | 'HIGH' | 'MEDIUM' | 'LOW';
        priorityScore: number;
        priorityReason: string;
        formTitle: string;
        introMessage: string;
        intakeQuestions: string[];
      };
      res.json({
        priority: parsed.priority,
        priorityScore: Math.max(0, Math.min(100, Math.round(Number(parsed.priorityScore) || 50))),
        priorityReason: String(parsed.priorityReason || ''),
        formTitle: String(parsed.formTitle || 'Quick Service & Requirement Check'),
        introMessage: String(parsed.introMessage || ''),
        intakeQuestions: Array.isArray(parsed.intakeQuestions) ? parsed.intakeQuestions.slice(0, 6).map(String) : [],
      });
    } catch (err) {
      const { status, message } = extractApiError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * AI Agent: Lead Rescue Plan & Follow-up Recovery (Smart Features 1 & 2)
   */
  app.post('/api/ai/lead-rescue-plan', async (req, res) => {
    try {
      const {
        businessName = 'Our Business',
        industryTemplate = 'kirana',
        customerName = 'Customer',
        source = 'WHATSAPP',
        problemSummary = '',
        intakeResponses = '',
        estimatedValueRupees = 0,
        daysIdle = 0,
        isOverdue = false,
        stage = 'NEW',
      } = (req.body || {}) as Record<string, unknown>;

      const ai = getGeminiClient();

      const prompt = [
        `Business: ${String(businessName)} (Industry: ${String(industryTemplate)})`,
        `Lead / Customer: ${String(customerName)} (Source: ${String(source)}, Stage: ${String(stage)})`,
        `Estimated Value: ₹${Number(estimatedValueRupees) || 0}`,
        `Idle Days: ${Number(daysIdle) || 0} · Overdue Follow-up: ${Boolean(isOverdue) ? 'YES' : 'NO'}`,
        `Problem Summary: ${String(problemSummary || 'Not provided yet')}`,
        `Customer Intake Responses: ${String(intakeResponses || 'Customer has not responded yet')}`,
        '',
        'Task:',
        '1. Re-score Lead Priority (URGENT, HIGH, MEDIUM, or LOW) and score 0-100 factoring in deal value, urgency of customer problem, and missed follow-up risk.',
        '2. Suggest a practical Rescue Angle (e.g., priority slot, callback window, quick diagnostic check) without offering unauthorised monetary discounts.',
        '3. Write a warm, human-reviewable rescue message ready for the staff member to send via WhatsApp/call.',
        '4. Give one concrete internal next action for the team.',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: prompt,
        system_instruction:
          'You are the Lead Rescue Strategist for HisabKitab.AI. Craft polite, high-conversion follow-up drafts tailored for Indian retail and service businesses. Never invent confirmed prices or auto-send messages.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              priority: { type: 'string', enum: ['URGENT', 'HIGH', 'MEDIUM', 'LOW'] },
              priorityScore: { type: 'integer' },
              priorityReason: { type: 'string' },
              rescueAngle: { type: 'string' },
              rescueMessage: { type: 'string' },
              recommendedAction: { type: 'string' },
            },
            required: ['priority', 'priorityScore', 'priorityReason', 'rescueAngle', 'rescueMessage', 'recommendedAction'],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: 'Model returned an empty response. Please try again.' });
        return;
      }
      const parsed = JSON.parse(raw) as {
        priority: 'URGENT' | 'HIGH' | 'MEDIUM' | 'LOW';
        priorityScore: number;
        priorityReason: string;
        rescueAngle: string;
        rescueMessage: string;
        recommendedAction: string;
      };
      res.json({
        priority: parsed.priority,
        priorityScore: Math.max(0, Math.min(100, Math.round(Number(parsed.priorityScore) || 50))),
        priorityReason: String(parsed.priorityReason || ''),
        rescueAngle: String(parsed.rescueAngle || ''),
        rescueMessage: String(parsed.rescueMessage || ''),
        recommendedAction: String(parsed.recommendedAction || ''),
      });
    } catch (err) {
      const { status, message } = extractApiError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * Smart Feature 4: Business Performance Insights (Permission-scoped server synthesis)
   */
  app.post('/api/ai/business-insights', async (req, res) => {
    try {
      const { businessName = 'Business', industryTemplate = 'kirana', role = 'owner', metrics = {} } =
        (req.body || {}) as Record<string, unknown>;

      const ai = getGeminiClient();

      const prompt = [
        `Business: ${String(businessName)} (${String(industryTemplate)})`,
        `Viewer Role: ${String(role)}`,
        `Operational & Pipeline Snapshot (JSON): ${JSON.stringify(metrics)}`,
        '',
        'Analyze only the provided metrics without inventing missing financial numbers.',
        'Provide:',
        '1. An executiveSummary (2-3 crisp sentences).',
        '2. 3 to 4 actionable insights across REVENUE, RECEIVABLES, LEADS, and INVENTORY (only covering categories present in the snapshot).',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: prompt,
        system_instruction:
          'You are the Business Performance Analyst for HisabKitab.AI. Be factual, concise, and grounded strictly in the provided metrics. Never fabricate revenue or profit figures when financial fields are omitted for restricted employee roles.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              executiveSummary: { type: 'string' },
              insights: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    category: { type: 'string', enum: ['REVENUE', 'RECEIVABLES', 'LEADS', 'INVENTORY'] },
                    severity: { type: 'string', enum: ['INFO', 'ATTENTION', 'OPPORTUNITY'] },
                    observation: { type: 'string' },
                    recommendedAction: { type: 'string' },
                  },
                  required: ['title', 'category', 'severity', 'observation', 'recommendedAction'],
                },
              },
            },
            required: ['executiveSummary', 'insights'],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: 'Model returned an empty response. Please try again.' });
        return;
      }
      const parsed = JSON.parse(raw) as {
        executiveSummary: string;
        insights: Array<{
          title: string;
          category: 'REVENUE' | 'RECEIVABLES' | 'LEADS' | 'INVENTORY';
          severity: 'INFO' | 'ATTENTION' | 'OPPORTUNITY';
          observation: string;
          recommendedAction: string;
        }>;
      };
      res.json({
        executiveSummary: String(parsed.executiveSummary || ''),
        insights: Array.isArray(parsed.insights) ? parsed.insights.slice(0, 5) : [],
      });
    } catch (err) {
      const { status, message } = extractApiError(err);
      res.status(status).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HisabKitab.AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start HisabKitab.AI server:', err);
  process.exit(1);
});
