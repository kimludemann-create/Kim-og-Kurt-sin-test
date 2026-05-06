import { useState, useCallback, useMemo } from "react";

// ─────────────────────────────────────────────────────────────────────────────
// NORWEGIAN PUBLIC HOLIDAYS 2025–2026
// ─────────────────────────────────────────────────────────────────────────────
const PUBLIC_HOLIDAYS = new Set([
  "2025-12-25", "2025-12-26",
  "2026-01-01",
  "2026-04-02", "2026-04-03", "2026-04-05", "2026-04-06",
  "2026-05-01", "2026-05-14", "2026-05-17", "2026-05-25",
  "2026-06-04", "2026-06-05",
  "2026-12-25", "2026-12-26",
]);

const INCORPORATION_HOURS = 2.5;

const CATEGORY = {
  ORDINARY: "ordinary",
  INCORPORATION: "incorporation",
  INTERNAL: "internal",
  HOLIDAY_COMP: "holiday_comp",
  UNKNOWN: "unknown",
};

function categorizeJobtype(jobbtype) {
  if (!jobbtype) return CATEGORY.UNKNOWN;
  const j = jobbtype.toLowerCase();
  if (j.includes("innarbeiding")) return CATEGORY.INCORPORATION;
  if (j.includes("helligdag") || j.includes("public holiday")) return CATEGORY.HOLIDAY_COMP;
  if (j.includes("intern")) return CATEGORY.INTERNAL;
  return CATEGORY.ORDINARY;
}

function isWeekend(dateStr) {
  const day = new Date(dateStr).getDay();
  return day === 0 || day === 6;
}
function isHoliday(dateStr) { return PUBLIC_HOLIDAYS.has(dateStr); }
function isWorkday(dateStr) { return !isWeekend(dateStr) && !isHoliday(dateStr); }

function formatDate(dateStr) {
  return new Date(dateStr).toLocaleDateString("nb-NO", {
    weekday: "short", day: "2-digit", month: "2-digit", year: "numeric"
  });
}

function parseTabData(raw) {
  const lines = raw.trim().split("\n").filter(l => l.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].split("\t").map(h => h.trim());
  return lines.slice(1).map(line => {
    const cells = line.split("\t").map(c => c.trim());
    const obj = {};
    headers.forEach((h, i) => { obj[h] = cells[i] || ""; });
    return obj;
  });
}

function mapRow(row) {
  const keys = Object.keys(row);
  const find = (...candidates) => {
    for (const c of candidates) {
      const k = keys.find(k => k.toLowerCase().includes(c.toLowerCase()));
      if (k) return row[k];
    }
    return "";
  };
  const dateRaw = find("dato", "date");
  const person = find("person", "ansatt", "employee", "name");
  const timerRaw = find("timer", "hours", "tid");
  const jobbtype = find("jobbtype", "job", "type", "aktivitet");
  const status = find("godkjenning", "status");
  const kunde = find("kunde", "customer", "client");
  const prosjekt = find("prosjekt", "project");
  let dateStr = "";
  if (dateRaw) {
    const d = new Date(dateRaw);
    if (!isNaN(d)) dateStr = d.toISOString().split("T")[0];
  }
  const timer = parseFloat(timerRaw?.replace(",", ".")) || 0;
  return { dateStr, person, timer, jobbtype, status, kunde, prosjekt };
}

function verifyEntries(rows) {
  const grouped = {};
  rows.forEach(r => {
    if (!r.dateStr || !r.person) return;
    const key = `${r.person}|||${r.dateStr}`;
    if (!grouped[key]) grouped[key] = { person: r.person, dateStr: r.dateStr, entries: [] };
    grouped[key].entries.push(r);
  });

  const results = [];
  Object.values(grouped).forEach(({ person, dateStr, entries }) => {
    const workday = isWorkday(dateStr);
    const weekend = isWeekend(dateStr);
    const holiday = isHoliday(dateStr);
    const ordinaryHours = entries.filter(e => categorizeJobtype(e.jobbtype) === CATEGORY.ORDINARY).reduce((s, e) => s + e.timer, 0);
    const incorporationHours = entries.filter(e => categorizeJobtype(e.jobbtype) === CATEGORY.INCORPORATION).reduce((s, e) => s + e.timer, 0);
    const internalHours = entries.filter(e => categorizeJobtype(e.jobbtype) === CATEGORY.INTERNAL).reduce((s, e) => s + e.timer, 0);
    const holidayCompHours = entries.filter(e => categorizeJobtype(e.jobbtype) === CATEGORY.HOLIDAY_COMP).reduce((s, e) => s + e.timer, 0);
    const totalHours = entries.reduce((s, e) => s + e.timer, 0);
    const issues = [];
    if (workday) {
      const hasOrdinaryWork = ordinaryHours > 0;
      const hasInternalFull = internalHours >= 7.5;
      if (hasOrdinaryWork && incorporationHours === 0)
        issues.push(`Mangler innarbeiding: jobbet ${ordinaryHours}t ordinært, men 0t innarbeiding registrert`);
      if (hasOrdinaryWork && incorporationHours > 0 && incorporationHours !== INCORPORATION_HOURS)
        issues.push(`Feil innarbeidingstimer: forventet ${INCORPORATION_HOURS}t, registrert ${incorporationHours}t`);
      if (incorporationHours > 0 && !hasOrdinaryWork && !hasInternalFull)
        issues.push(`Innarbeiding uten ordinært arbeid (${incorporationHours}t) – mulig feil`);
    } else if (weekend || holiday) {
      if (incorporationHours > 0)
        issues.push(`Innarbeiding ${incorporationHours}t på ${holiday ? "helligdag" : "helg"} – sjekk om korrekt`);
    }
    results.push({ person, dateStr, workday, weekend, holiday, ordinaryHours, incorporationHours, internalHours, holidayCompHours, totalHours, issues, ok: issues.length === 0, entries });
  });
  results.sort((a, b) => a.person.localeCompare(b.person) || a.dateStr.localeCompare(b.dateStr));
  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// SCOPED WORKERS
// ─────────────────────────────────────────────────────────────────────────────
const SCOPED_WORKERS = [
  { name: "Marius Ivanauskas", ansattnr: "583", stilling: "Parkettlegger (rotasjon)", avdeling: "Gulv", initials: "MI" },
  { name: "Jozef Pluta",       ansattnr: "718", stilling: "Gulvlegger",               avdeling: "Gulv", initials: "JP" },
];
const SCOPED_NAMES = new Set(SCOPED_WORKERS.map(w => w.name));

const SAMPLE_TSV = "Godkjenningsstatus\tDato\tPerson\tTimer\tJobbtype\tKunde\tProsjekt\nIkke gjennomg\u00e5tt\t2026-05-05\tMarius Ivanauskas\t7.5\tGulvlegging / fagarbeider\tBacke Rogaland AS\tGU-02481 Skarabakken Aktivitetssenter\nIkke gjennomg\u00e5tt\t2026-05-05\tMarius Ivanauskas\t2.5\tInnarbeiding\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-05-04\tMarius Ivanauskas\t7.5\tGulvlegging / fagarbeider\tBacke Rogaland AS\tGU-02481 Skarabakken Aktivitetssenter\nIkke gjennomg\u00e5tt\t2026-05-04\tMarius Ivanauskas\t2.5\tInnarbeiding\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-05-01\tMarius Ivanauskas\t7.5\tHelligdagsgodtgj\u00f8relse / Public holiday comp.\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-04-30\tMarius Ivanauskas\t7.5\tGulvlegging / fagarbeider\tBacke Rogaland AS\tGU-02481 Skarabakken Aktivitetssenter\nIkke gjennomg\u00e5tt\t2026-04-29\tMarius Ivanauskas\t7.5\tGulvlegging / fagarbeider\tBacke Rogaland AS\tGU-02481 Skarabakken Aktivitetssenter\nIkke gjennomg\u00e5tt\t2026-04-29\tMarius Ivanauskas\t2.5\tInnarbeiding\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-04-28\tMarius Ivanauskas\t7.5\tGulvlegging / fagarbeider\tBacke Rogaland AS\tGU-02481 Skarabakken Aktivitetssenter\nIkke gjennomg\u00e5tt\t2026-04-28\tMarius Ivanauskas\t2.5\tInnarbeiding\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-04-25\tMarius Ivanauskas\t4.0\tInnarbeiding\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-04-23\tMarius Ivanauskas\t2.5\tInnarbeiding\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-05-05\tJozef Pluta\t7.5\tGulvlegging / fagarbeider\tBacke Rogaland AS\tGU-02480 Prosjekt Gulv\nIkke gjennomg\u00e5tt\t2026-05-05\tJozef Pluta\t2.5\tInnarbeiding\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-05-04\tJozef Pluta\t7.5\tGulvlegging / fagarbeider\tBacke Rogaland AS\tGU-02480 Prosjekt Gulv\nIkke gjennomg\u00e5tt\t2026-05-04\tJozef Pluta\t2.5\tInnarbeiding\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-05-01\tJozef Pluta\t7.5\tHelligdagsgodtgj\u00f8relse / Public holiday comp.\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-04-30\tJozef Pluta\t7.5\tGulvlegging / fagarbeider\tBacke Rogaland AS\tGU-02480 Prosjekt Gulv\nIkke gjennomg\u00e5tt\t2026-04-30\tJozef Pluta\t2.5\tInnarbeiding\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-04-29\tJozef Pluta\t7.5\tGulvlegging / fagarbeider\tBacke Rogaland AS\tGU-02480 Prosjekt Gulv\nIkke gjennomg\u00e5tt\t2026-04-29\tJozef Pluta\t2.5\tInnarbeiding\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-04-28\tJozef Pluta\t7.5\tGulvlegging / fagarbeider\tBacke Rogaland AS\tGU-02480 Prosjekt Gulv\nIkke gjennomg\u00e5tt\t2026-04-28\tJozef Pluta\t2.5\tInnarbeiding\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv\nIkke gjennomg\u00e5tt\t2026-04-25\tJozef Pluta\t7.5\tGulvlegging / fagarbeider\tBacke Rogaland AS\tGU-02480 Prosjekt Gulv\nIkke gjennomg\u00e5tt\t2026-04-23\tJozef Pluta\t7.5\tGulvlegging / fagarbeider\tBacke Rogaland AS\tGU-02480 Prosjekt Gulv\nIkke gjennomg\u00e5tt\t2026-04-23\tJozef Pluta\t2.5\tInnarbeiding\tInteri\u00f8rfaghuset T. Lund AS\t00003-Interne timer Gulv";

// ─────────────────────────────────────────────────────────────────────────────
// DESIGN TOKENS
// ─────────────────────────────────────────────────────────────────────────────
const C = {
  bg: "#F7F8FA",
  bgCard: "#FFFFFF",
  bgMuted: "#F0F2F6",
  border: "#E4E7ED",
  borderStrong: "#CDD2DC",
  text: "#1A1F2E",
  textMid: "#4B5473",
  textMuted: "#8C93A8",
  accent: "#2E5BE8",
  accentLight: "#EEF2FD",
  accentMid: "#C7D4F9",
  green: "#16A34A",
  greenBg: "#F0FDF4",
  greenBorder: "#86EFAC",
  greenLight: "#DCFCE7",
  red: "#DC2626",
  redBg: "#FEF2F2",
  redBorder: "#FCA5A5",
  redLight: "#FEE2E2",
  amber: "#D97706",
  amberBg: "#FFFBEB",
  amberBorder: "#FCD34D",
  purple: "#7C3AED",
  purpleLight: "#EDE9FE",
};

export default function App() {
  const [rawInput, setRawInput] = useState("");
  const [parsed, setParsed] = useState(null);
  const [filterPerson, setFilterPerson] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [expandedDay, setExpandedDay] = useState(null);
  const [step, setStep] = useState("input");

  const handleParse = useCallback(() => {
    const allRows = parseTabData(rawInput).map(mapRow).filter(r => r.dateStr && r.person);
    const rows = allRows.filter(r => SCOPED_NAMES.has(r.person));
    const results = verifyEntries(rows);
    setParsed(results);
    setStep("results");
    setFilterPerson("all");
    setFilterStatus("all");
    setExpandedDay(null);
  }, [rawInput]);

  const handleSample = useCallback(() => { setRawInput(SAMPLE_TSV); }, []);

  const persons = useMemo(() => {
    if (!parsed) return [];
    return SCOPED_WORKERS.map(w => w.name).filter(n => parsed.some(r => r.person === n));
  }, [parsed]);

  const filtered = useMemo(() => {
    if (!parsed) return [];
    return parsed.filter(r => {
      if (filterPerson !== "all" && r.person !== filterPerson) return false;
      if (filterStatus === "issues" && r.ok) return false;
      if (filterStatus === "ok" && !r.ok) return false;
      return true;
    });
  }, [parsed, filterPerson, filterStatus]);

  const summary = useMemo(() => {
    if (!parsed) return null;
    const byPerson = {};
    parsed.forEach(r => {
      if (!byPerson[r.person]) byPerson[r.person] = { total: 0, issues: 0, ordTotal: 0, incTotal: 0 };
      byPerson[r.person].total++;
      if (!r.ok) byPerson[r.person].issues++;
      byPerson[r.person].ordTotal += r.ordinaryHours;
      byPerson[r.person].incTotal += r.incorporationHours;
    });
    return { totalDays: parsed.length, issuesDays: parsed.filter(r => !r.ok).length, byPerson };
  }, [parsed]);

  const issueCount = parsed ? parsed.filter(r => !r.ok).length : 0;
  const okCount = parsed ? parsed.filter(r => r.ok).length : 0;
  const lineCount = rawInput.split("\n").filter(l => l.trim()).length;

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.text, fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Fraunces:ital,opsz,wght@0,9..144,300;0,9..144,600;1,9..144,300&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { background: ${C.bg}; }
        ::-webkit-scrollbar { width: 5px; }
        ::-webkit-scrollbar-track { background: ${C.bgMuted}; }
        ::-webkit-scrollbar-thumb { background: ${C.borderStrong}; border-radius: 10px; }
        textarea { font-family: 'SF Mono', 'Fira Code', monospace; resize: vertical; outline: none; }
        textarea:focus { border-color: ${C.accent} !important; box-shadow: 0 0 0 3px ${C.accentLight}; }
        .tag { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 20px; font-size: 11px; font-weight: 600; letter-spacing: 0.02em; }
        .row-card { transition: box-shadow 0.15s, transform 0.1s; cursor: pointer; }
        .row-card:hover { box-shadow: 0 4px 16px rgba(0,0,0,0.08); transform: translateY(-1px); }
        .worker-card { transition: box-shadow 0.15s, transform 0.1s; cursor: pointer; }
        .worker-card:hover { box-shadow: 0 6px 20px rgba(0,0,0,0.1); transform: translateY(-2px); }
        .pill-btn { cursor: pointer; padding: 7px 16px; border-radius: 20px; font-size: 13px; font-weight: 500; font-family: inherit; transition: all 0.15s; border: 1.5px solid transparent; }
        .pill-btn-outline { background: white; border-color: ${C.border}; color: ${C.textMid}; }
        .pill-btn-outline:hover { border-color: ${C.accent}; color: ${C.accent}; background: ${C.accentLight}; }
        .pill-btn-active { background: ${C.accent}; color: white; border-color: ${C.accent}; }
        .parse-btn { cursor: pointer; background: ${C.accent}; border: none; color: white; padding: 13px 32px; border-radius: 10px; font-family: inherit; font-size: 15px; font-weight: 600; transition: all 0.15s; box-shadow: 0 4px 14px rgba(46,91,232,0.3); }
        .parse-btn:hover { background: #2450cc; box-shadow: 0 6px 20px rgba(46,91,232,0.4); transform: translateY(-1px); }
        .parse-btn:disabled { background: ${C.borderStrong}; box-shadow: none; transform: none; cursor: not-allowed; }
        .sample-btn { cursor: pointer; background: white; border: 1.5px solid ${C.border}; color: ${C.textMid}; padding: 13px 20px; border-radius: 10px; font-family: inherit; font-size: 14px; font-weight: 500; transition: all 0.15s; }
        .sample-btn:hover { border-color: ${C.accent}; color: ${C.accent}; background: ${C.accentLight}; }
        .back-btn { cursor: pointer; background: white; border: 1.5px solid ${C.border}; color: ${C.textMid}; padding: 8px 18px; border-radius: 8px; font-family: inherit; font-size: 13px; font-weight: 500; transition: all 0.15s; }
        .back-btn:hover { border-color: ${C.accent}; color: ${C.accent}; }
        select { background: white; border: 1.5px solid ${C.border}; color: ${C.text}; padding: 8px 14px; border-radius: 8px; font-family: inherit; font-size: 13px; font-weight: 500; outline: none; cursor: pointer; }
        select:focus { border-color: ${C.accent}; box-shadow: 0 0 0 3px ${C.accentLight}; }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
        .fade-in { animation: fadeIn 0.3s ease forwards; }
        @keyframes slideDown { from { opacity: 0; max-height: 0; } to { opacity: 1; max-height: 400px; } }
        .slide-down { animation: slideDown 0.2s ease forwards; overflow: hidden; }
      `}</style>

      {/* ── TOP NAV ── */}
      <nav style={{
        background: "white",
        borderBottom: `1px solid ${C.border}`,
        padding: "0 40px",
        display: "flex",
        alignItems: "center",
        height: 64,
        position: "sticky",
        top: 0,
        zIndex: 100,
        boxShadow: "0 1px 8px rgba(0,0,0,0.06)",
      }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
          <span style={{
            fontFamily: "'Fraunces', Georgia, serif",
            fontSize: 22,
            fontWeight: 600,
            color: C.accent,
            letterSpacing: "-0.3px",
          }}>Arbeidsplan</span>
          <span style={{ fontSize: 13, color: C.textMuted, fontWeight: 400 }}>Innarbeidingskontroll · T. Lund AS</span>
        </div>

        {parsed && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 20, alignItems: "center" }}>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <div style={{ width: 8, height: 8, borderRadius: "50%", background: C.green }} />
              <span style={{ fontSize: 13, color: C.textMid, fontWeight: 500 }}>{okCount} OK</span>
            </div>
            {issueCount > 0 && (
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <div style={{ width: 8, height: 8, borderRadius: "50%", background: C.red }} />
                <span style={{ fontSize: 13, color: C.red, fontWeight: 600 }}>{issueCount} avvik</span>
              </div>
            )}
            <button className="back-btn" onClick={() => { setStep("input"); setParsed(null); }}>
              ← Ny analyse
            </button>
          </div>
        )}
      </nav>

      {/* ── INPUT STEP ── */}
      {step === "input" && (
        <div style={{ maxWidth: 800, margin: "0 auto", padding: "60px 24px" }} className="fade-in">

          {/* Hero */}
          <div style={{ marginBottom: 48, textAlign: "center" }}>
            <h1 style={{
              fontFamily: "'Fraunces', Georgia, serif",
              fontSize: 42,
              fontWeight: 300,
              color: C.text,
              letterSpacing: "-1px",
              lineHeight: 1.15,
              marginBottom: 14,
            }}>
              Verifiser <em style={{ fontStyle: "italic", color: C.accent }}>innarbeiding</em>
            </h1>
            <p style={{ fontSize: 16, color: C.textMid, lineHeight: 1.6, maxWidth: 520, margin: "0 auto" }}>
              Last inn timelister fra Excel og sjekk at T11-innarbeiding er korrekt registrert iht. gjennomsnittsavtalen.
            </p>
          </div>

          {/* Worker chips */}
          <div style={{ display: "flex", gap: 12, justifyContent: "center", marginBottom: 44 }}>
            {SCOPED_WORKERS.map(w => (
              <div key={w.name} style={{
                background: "white",
                border: `1.5px solid ${C.border}`,
                borderRadius: 12,
                padding: "12px 20px",
                display: "flex",
                gap: 12,
                alignItems: "center",
                boxShadow: "0 2px 8px rgba(0,0,0,0.05)",
              }}>
                <div style={{
                  width: 36, height: 36, borderRadius: "50%",
                  background: C.accentLight, border: `2px solid ${C.accentMid}`,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 13, fontWeight: 700, color: C.accent,
                }}>
                  {w.initials}
                </div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: C.text }}>{w.name}</div>
                  <div style={{ fontSize: 11, color: C.textMuted }}>#{w.ansattnr} · {w.stilling}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Rule cards */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 36 }}>
            {[
              { label: "Ordinære timer", val: "7,5t", sub: "per arbeidsdag", color: C.accent, bg: C.accentLight },
              { label: "Innarbeiding T11", val: "2,5t", sub: "per arbeidsdag", color: C.purple, bg: C.purpleLight },
              { label: "Totalt per dag", val: "10,0t", sub: "mandag – fredag", color: C.green, bg: C.greenBg },
            ].map(item => (
              <div key={item.label} style={{
                background: item.bg,
                border: `1.5px solid ${item.color}22`,
                borderRadius: 12,
                padding: "18px 20px",
                textAlign: "center",
              }}>
                <div style={{ fontSize: 28, fontFamily: "'Fraunces', serif", fontWeight: 600, color: item.color, marginBottom: 4 }}>{item.val}</div>
                <div style={{ fontSize: 13, fontWeight: 600, color: item.color }}>{item.label}</div>
                <div style={{ fontSize: 11, color: C.textMuted, marginTop: 2 }}>{item.sub}</div>
              </div>
            ))}
          </div>

          {/* Paste area */}
          <div style={{
            background: "white",
            border: `1.5px solid ${C.border}`,
            borderRadius: 16,
            overflow: "hidden",
            boxShadow: "0 2px 12px rgba(0,0,0,0.06)",
            marginBottom: 20,
          }}>
            <div style={{ padding: "14px 20px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: 8, background: C.bgMuted }}>
              <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#FC615D" }} />
              <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#FDBC40" }} />
              <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#34C749" }} />
              <span style={{ marginLeft: 8, fontSize: 12, color: C.textMuted, fontFamily: "monospace" }}>
                Excel-data (kopier og lim inn)
              </span>
              {lineCount > 1 && (
                <span style={{ marginLeft: "auto", fontSize: 11, color: C.textMuted }}>
                  {lineCount - 1} rader
                </span>
              )}
            </div>
            <textarea
              value={rawInput}
              onChange={e => setRawInput(e.target.value)}
              placeholder={"Godkjenningsstatus\tDato\tPerson\tTimer\tJobbtype\tKunde\tProsjekt\nIkke gjennomgått\t2026-05-05\tMarius Ivanauskas\t7.5\tGulvlegging / fagarbeider\t..."}
              style={{
                width: "100%",
                minHeight: 200,
                background: "white",
                border: "none",
                color: C.textMid,
                fontSize: 12,
                padding: "16px 20px",
                lineHeight: 1.6,
              }}
            />
          </div>

          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <button className="parse-btn" onClick={handleParse} disabled={!rawInput.trim()}>
              Analyser →
            </button>
            <button className="sample-btn" onClick={handleSample}>
              Last inn testdata
            </button>
          </div>
        </div>
      )}

      {/* ── RESULTS STEP ── */}
      {step === "results" && summary && (
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "36px 24px" }} className="fade-in">

          {/* Worker summary cards */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 32 }}>
            {SCOPED_WORKERS.filter(w => summary.byPerson[w.name]).map(w => {
              const stats = summary.byPerson[w.name];
              const hasIssues = stats.issues > 0;
              return (
                <div
                  key={w.name}
                  className="worker-card"
                  onClick={() => { setFilterPerson(filterPerson === w.name ? "all" : w.name); setFilterStatus("all"); }}
                  style={{
                    background: "white",
                    border: `2px solid ${filterPerson === w.name ? C.accent : (hasIssues ? C.redBorder : C.greenBorder)}`,
                    borderRadius: 16,
                    padding: "24px 28px",
                    boxShadow: filterPerson === w.name ? `0 0 0 4px ${C.accentLight}` : "0 2px 8px rgba(0,0,0,0.06)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
                    <div style={{
                      width: 48, height: 48, borderRadius: "50%",
                      background: hasIssues ? C.redLight : C.greenLight,
                      border: `2px solid ${hasIssues ? C.redBorder : C.greenBorder}`,
                      display: "flex", alignItems: "center", justifyContent: "center",
                      fontSize: 15, fontWeight: 700, color: hasIssues ? C.red : C.green, flexShrink: 0,
                    }}>
                      {w.initials}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 16, fontWeight: 700, color: C.text, marginBottom: 2 }}>{w.name}</div>
                      <div style={{ fontSize: 12, color: C.textMuted }}>#{w.ansattnr} · {w.stilling} · {w.avdeling}</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      {hasIssues ? (
                        <div style={{ background: C.redLight, border: `1px solid ${C.redBorder}`, borderRadius: 8, padding: "6px 14px" }}>
                          <div style={{ fontSize: 20, fontWeight: 700, color: C.red }}>{stats.issues}</div>
                          <div style={{ fontSize: 10, color: C.red, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" }}>avvik</div>
                        </div>
                      ) : (
                        <div style={{ background: C.greenLight, border: `1px solid ${C.greenBorder}`, borderRadius: 8, padding: "6px 14px" }}>
                          <div style={{ fontSize: 20, fontWeight: 700, color: C.green }}>✓</div>
                          <div style={{ fontSize: 10, color: C.green, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" }}>OK</div>
                        </div>
                      )}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 20, marginTop: 18, paddingTop: 16, borderTop: `1px solid ${C.border}` }}>
                    <div>
                      <div style={{ fontSize: 18, fontFamily: "'Fraunces', serif", fontWeight: 600, color: C.text }}>{stats.ordTotal}t</div>
                      <div style={{ fontSize: 11, color: C.textMuted }}>Ordinært</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 18, fontFamily: "'Fraunces', serif", fontWeight: 600, color: C.purple }}>{stats.incTotal}t</div>
                      <div style={{ fontSize: 11, color: C.textMuted }}>Innarbeiding</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 18, fontFamily: "'Fraunces', serif", fontWeight: 600, color: C.textMid }}>{stats.total}</div>
                      <div style={{ fontSize: 11, color: C.textMuted }}>Dager</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Filter bar */}
          <div style={{
            background: "white",
            border: `1px solid ${C.border}`,
            borderRadius: 12,
            padding: "12px 16px",
            display: "flex",
            gap: 10,
            alignItems: "center",
            flexWrap: "wrap",
            marginBottom: 16,
            boxShadow: "0 1px 4px rgba(0,0,0,0.04)",
          }}>
            <select value={filterPerson} onChange={e => setFilterPerson(e.target.value)}>
              <option value="all">Alle arbeidere</option>
              {persons.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
            <div style={{ display: "flex", gap: 6 }}>
              {[["all","Alle"], ["issues", `⚠ Avvik (${issueCount})`], ["ok", `✓ OK (${okCount})`]].map(([val, label]) => (
                <button
                  key={val}
                  className={`pill-btn ${filterStatus === val ? "pill-btn-active" : "pill-btn-outline"}`}
                  onClick={() => setFilterStatus(val)}
                >{label}</button>
              ))}
            </div>
            <span style={{ marginLeft: "auto", fontSize: 12, color: C.textMuted }}>
              {filtered.length} dager vist
            </span>
          </div>

          {/* Results list */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {filtered.length === 0 && (
              <div style={{ textAlign: "center", color: C.textMuted, padding: "60px 0", fontSize: 15 }}>
                Ingen dager matcher filteret
              </div>
            )}
            {filtered.map((r, i) => {
              const isExpanded = expandedDay === `${r.person}|${r.dateStr}`;
              const isIssue = !r.ok && r.workday;
              const isNeutral = !r.workday;

              const borderColor = isNeutral ? C.border : isIssue ? C.redBorder : C.greenBorder;
              const leftColor = isNeutral ? C.borderStrong : isIssue ? C.red : C.green;

              return (
                <div
                  key={i}
                  className="row-card"
                  onClick={() => setExpandedDay(isExpanded ? null : `${r.person}|${r.dateStr}`)}
                  style={{
                    background: "white",
                    border: `1.5px solid ${borderColor}`,
                    borderRadius: 12,
                    overflow: "hidden",
                    boxShadow: "0 1px 4px rgba(0,0,0,0.04)",
                  }}
                >
                  {/* Left accent bar */}
                  <div style={{ display: "flex" }}>
                    <div style={{ width: 4, background: leftColor, flexShrink: 0 }} />
                    <div style={{ flex: 1, padding: "12px 18px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>

                        {/* Date */}
                        <div style={{ minWidth: 190 }}>
                          <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{formatDate(r.dateStr)}</span>
                          {r.holiday && <span className="tag" style={{ background: C.amberBg, color: C.amber, border: `1px solid ${C.amberBorder}`, marginLeft: 6 }}>helligdag</span>}
                          {r.weekend && <span className="tag" style={{ background: C.bgMuted, color: C.textMuted, border: `1px solid ${C.border}`, marginLeft: 6 }}>helg</span>}
                        </div>

                        {/* Person */}
                        <div style={{ fontSize: 13, fontWeight: 600, color: isIssue ? C.red : (isNeutral ? C.textMuted : C.green), minWidth: 170 }}>
                          {r.person.split(" ")[0]} {r.person.split(" ").slice(-1)[0]}
                        </div>

                        {/* Hours pills */}
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {r.ordinaryHours > 0 && (
                            <span className="tag" style={{ background: C.accentLight, color: C.accent, border: `1px solid ${C.accentMid}` }}>
                              {r.ordinaryHours}t ordinær
                            </span>
                          )}
                          {r.incorporationHours > 0 && (
                            <span className="tag" style={{ background: C.purpleLight, color: C.purple, border: `1px solid #DDD6FE` }}>
                              {r.incorporationHours}t innarbeid.
                            </span>
                          )}
                          {r.internalHours > 0 && (
                            <span className="tag" style={{ background: C.bgMuted, color: C.textMid, border: `1px solid ${C.border}` }}>
                              {r.internalHours}t intern
                            </span>
                          )}
                          {r.holidayCompHours > 0 && (
                            <span className="tag" style={{ background: C.amberBg, color: C.amber, border: `1px solid ${C.amberBorder}` }}>
                              {r.holidayCompHours}t helligd.
                            </span>
                          )}
                        </div>

                        {/* Issue label */}
                        {isIssue && (
                          <div style={{ marginLeft: "auto", fontSize: 12, color: C.red, fontWeight: 600, maxWidth: 280, textAlign: "right" }}>
                            ⚠ {r.issues[0]}
                          </div>
                        )}

                        {/* Chevron */}
                        <div style={{
                          marginLeft: isIssue ? 8 : "auto",
                          color: C.textMuted,
                          fontSize: 12,
                          fontWeight: 700,
                          transition: "transform 0.15s",
                          transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)",
                        }}>▾</div>
                      </div>

                      {/* Expanded detail */}
                      {isExpanded && (
                        <div className="slide-down" style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${C.border}` }}>
                          {r.issues.length > 0 && (
                            <div style={{ marginBottom: 12 }}>
                              <div style={{ fontSize: 11, fontWeight: 700, color: C.textMuted, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>Avvik</div>
                              {r.issues.map((issue, j) => (
                                <div key={j} style={{
                                  fontSize: 13, color: C.red,
                                  background: C.redBg, border: `1px solid ${C.redBorder}`,
                                  borderRadius: 8, padding: "10px 14px", marginBottom: 6, fontWeight: 500,
                                }}>
                                  ⚠ {issue}
                                </div>
                              ))}
                            </div>
                          )}
                          <div style={{ fontSize: 11, fontWeight: 700, color: C.textMuted, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>Timelinjer</div>
                          <div style={{ background: C.bgMuted, borderRadius: 8, overflow: "hidden" }}>
                            {r.entries.map((e, j) => (
                              <div key={j} style={{
                                display: "flex", gap: 12, fontSize: 12, padding: "10px 14px",
                                borderBottom: j < r.entries.length - 1 ? `1px solid ${C.border}` : "none",
                                alignItems: "center",
                              }}>
                                <span style={{
                                  fontFamily: "'Fraunces', serif", fontSize: 15, fontWeight: 600,
                                  color: C.accent, width: 36,
                                }}>{e.timer}t</span>
                                <span style={{ color: C.text, fontWeight: 500, flex: 1 }}>{e.jobbtype}</span>
                                <span style={{ color: C.textMuted, fontSize: 11 }}>{e.prosjekt}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
