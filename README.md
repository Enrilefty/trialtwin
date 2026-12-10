# TrialTwin

Find clinical trials worth asking your doctor about.

**Demo video:** https://youtu.be/ZRL8cdRULiQ

**Live app:** https://trialtwin-jam.netlify.app

Type a condition, an age and a city. TrialTwin reads the studies that are recruiting right now on ClinicalTrials.gov, keeps the ones that fit your age and sex, and lists the closest ones first. An AI model then reads each trial's full eligibility criteria against what you told it and marks each rule as met, not met or unknown, with questions to bring to your doctor. One tap turns the shortlist into a PDF for the appointment.

Built at the Codex Community Hack Night (Video Generation Jam), San Francisco, December 9, 2026.

## How it works

- **Search:** the page calls the public ClinicalTrials.gov API v2 from the browser. It starts within 50 miles and widens (150, 400, 1,200 miles, then the whole U.S.) only while fewer than three trials fit. U.S. sites only; the distance shown is to the nearest site that is enrolling now.
- **Place lookup:** Open-Meteo geocoding. Accepts "City, ST", full state names and ZIP codes.
- **Spelling:** NLM Clinical Tables autocomplete, plus a local "did you mean" fixer over 2,810 condition names (`conditions.js`).
- **Eligibility check:** a Netlify function (`netlify/functions/check.mjs`) fetches the trial's criteria on the server and asks an OpenAI model for a structured verdict (strict JSON schema, nothing stored).
- **Doctor report:** a real-text PDF built in the browser with jsPDF, plus print, email and copy.

Nothing a visitor types is saved.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole app: page, styles and script |
| `conditions.js` | Condition names for spell checking |
| `netlify/functions/check.mjs` | The AI eligibility check |
| `vendor/jspdf.umd.min.js` | jsPDF (MIT), used for the PDF |

## Run it

```
npm install
netlify dev
```

The eligibility check needs an `OPENAI_API_KEY` environment variable. Everything else works without one.

## Not medical advice

TrialTwin shows possible matches from public listings. Only the study team and your care team can confirm eligibility.
