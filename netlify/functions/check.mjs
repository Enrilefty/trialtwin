// TrialTwin eligibility check: reads one trial's full criteria from ClinicalTrials.gov
// and asks OpenAI how the patient's details line up, criterion by criterion.
// Nothing the patient types is stored or logged here (store: false on the API call).
import OpenAI from "openai";

const client = new OpenAI(); // reads OPENAI_API_KEY from the Netlify environment
const MODEL = "gpt-6.2-sol-healthcare";

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "headline", "criteria", "questions_for_doctor"],
  properties: {
    verdict: { type: "string", enum: ["likely_fit", "possible_fit", "unlikely_fit"] },
    headline: { type: "string" },
    criteria: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["criterion", "status", "note"],
        properties: {
          criterion: { type: "string" },
          status: { type: "string", enum: ["meets", "does_not_meet", "unknown"] },
          note: { type: "string" },
        },
      },
    },
    questions_for_doctor: { type: "array", items: { type: "string" } },
  },
};

const SYSTEM = `You help patients and families prepare to talk with their doctor about a clinical trial.
You compare the patient's details with the trial's eligibility criteria. You never decide eligibility:
only the study team and the patient's care team can. Write in plain English at about an 8th-grade level.

Rules:
- verdict: likely_fit only when every key criterion you can check is met and none is clearly failed;
  unlikely_fit when any key criterion is clearly not met; otherwise possible_fit.
- headline: one sentence, under 25 words, that says why.
- criteria: the 4 to 6 criteria that matter most for this patient, each rewritten in under 15 words.
  status "unknown" whenever the patient's details don't say. note: under 20 words, plain English.
- questions_for_doctor: 2 or 3 short questions the patient can ask their doctor about this trial.
- Never promise benefit, never give treatment advice, never invent facts about the patient.`;

const clip = (s, n) => String(s ?? "").slice(0, n);
const ERR = "\n@@ERROR:";

export default async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  let body;
  try { body = await req.json(); } catch { return new Response("Bad JSON", { status: 400 }); }

  const nct = String(body.nctId || "");
  if (!/^NCT\d{8}$/.test(nct)) return new Response("Bad trial id", { status: 400 });
  const p = body.patient || {};
  const patient = {
    condition: clip(p.condition, 120),
    age: Number(p.age) || null,
    sex: clip(p.sex, 20),
    details: clip(p.details, 2500),
  };

  // Fetch the trial ourselves so the criteria can't be spoofed by the browser.
  const fields = "NCTId,BriefTitle,Phase,Condition,EligibilityCriteria,MinimumAge,MaximumAge,Sex";
  const ct = await fetch(`https://clinicaltrials.gov/api/v2/studies/${nct}?fields=${fields}`);
  if (!ct.ok) return new Response("Trial not found", { status: 404 });
  const study = (await ct.json()).protocolSection || {};
  const el = study.eligibilityModule || {};

  const prompt = `TRIAL ${nct}: ${study.identificationModule?.briefTitle}
Phase: ${(study.designModule?.phases || []).join(", ") || "not listed"}
Ages: ${el.minimumAge || "any"} to ${el.maximumAge || "no upper limit"}; Sex: ${el.sex || "all"}

ELIGIBILITY CRITERIA (from ClinicalTrials.gov):
${clip(el.eligibilityCriteria, 12000)}

PATIENT (entered by the patient or family, unverified):
Condition: ${patient.condition}
Age: ${patient.age ?? "not given"}
Sex: ${patient.sex || "not given"}
Other details: ${patient.details || "none given"}`;

  let stream;
  try {
    stream = await client.responses.create({
      model: MODEL,
      instructions: SYSTEM,
      input: prompt,
      max_output_tokens: 4000,
      reasoning: { effort: "low" },
      text: { format: { type: "json_schema", name: "eligibility_check", strict: true, schema: SCHEMA } },
      store: false,
      stream: true,
    });
  } catch (e) {
    return new Response("AI error " + (e?.status || ""), { status: 502 });
  }

  // Stream text to the browser as it arrives so the request never sits idle.
  const enc = new TextEncoder();
  const out = new ReadableStream({
    async start(controller) {
      try {
        for await (const ev of stream) {
          if (ev.type === "response.output_text.delta") controller.enqueue(enc.encode(ev.delta));
          else if (ev.type === "response.refusal.delta" || ev.type === "response.failed" || ev.type === "error") {
            controller.enqueue(enc.encode(ERR + ev.type));
            break;
          } else if (ev.type === "response.incomplete") {
            controller.enqueue(enc.encode(ERR + "incomplete"));
          }
        }
      } catch (e) {
        controller.enqueue(enc.encode(ERR + (e?.status || "upstream")));
      }
      controller.close();
    },
  });
  return new Response(out, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
};

// At most 120 checks a minute per network address: a speed bump against scripts running up the OpenAI bill.
// (A whole venue on one Wi-Fi shares an address, so keep this roomy. The real cap is a budget on the OpenAI key.)
export const config = {
  path: "/api/check",
  rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
