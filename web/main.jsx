import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  createContext,
  useContext,
} from "react";
import { createRoot } from "react-dom/client";
import {
  HashRouter,
  Routes,
  Route,
  NavLink,
  useParams,
  useNavigate,
  useLocation,
} from "react-router-dom";
import { Provider, useSelector, useDispatch } from "react-redux";
import { configureStore, createSlice } from "@reduxjs/toolkit";
import "bootstrap/dist/css/bootstrap.min.css";
import "./style.css";

// ---------- API Client with Status Classification ----------
class ApiError extends Error {
  constructor(message, status, requestId) {
    super(message);
    this.status = status;
    this.requestId = requestId;
  }
}

async function api(path, body) {
  let r;
  try {
    r = await fetch("/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(sessionStorage.token
          ? { Authorization: "Bearer " + sessionStorage.token }
          : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("Disconnected from Royal Archive server", 0, null);
  }
  const reqId = r.headers.get("X-Request-Id");
  let data = null;
  try {
    data = await r.json();
  } catch {
    data = { message: r.statusText };
  }
  if (!r.ok) {
    const msg = Array.isArray(data?.message)
      ? data.message.join("; ")
      : data?.message || r.statusText;
    throw new ApiError(msg, r.status, reqId);
  }
  return data;
}

// ---------- Redux Store (User Draft & Comparison State) ----------
const workspaceSlice = createSlice({
  name: "workspace",
  initialState: {
    pinnedKey: "",
    inspectedFragment: "",
    workbenchRows: null, // [ [ {id, reverse}, ... ], [ {id, reverse}, ... ] ]
    selectedSlot: null, // { row, col }
    allowanceOverride: "",
    compareConstant: false,
  },
  reducers: {
    setPinned: (st, { payload }) => {
      st.pinnedKey = payload || "";
    },
    setInspectedFragment: (st, { payload }) => {
      st.inspectedFragment = payload || "";
    },
    setWorkbenchRows: (st, { payload }) => {
      st.workbenchRows = payload;
      st.selectedSlot = null;
    },
    selectSlot: (st, { payload }) => {
      if (!st.workbenchRows) return;
      if (!st.selectedSlot) {
        st.selectedSlot = payload;
        return;
      }
      const a = st.selectedSlot;
      const b = payload;
      if (a.row === b.row && a.col === b.col) {
        st.selectedSlot = null;
        return;
      }
      const next = st.workbenchRows.map((r) => r.map((x) => ({ ...x })));
      const tmp = next[a.row][a.col];
      next[a.row][a.col] = next[b.row][b.col];
      next[b.row][b.col] = tmp;
      st.workbenchRows = next;
      st.selectedSlot = null;
    },
    flipSlot: (st, { payload }) => {
      if (!st.workbenchRows) return;
      const { row, col } = payload;
      const next = st.workbenchRows.map((r) => r.map((x) => ({ ...x })));
      next[row][col].reverse = !next[row][col].reverse;
      st.workbenchRows = next;
    },
    setAllowanceOverride: (st, { payload }) => {
      st.allowanceOverride = payload;
    },
    setCompareConstant: (st, { payload }) => {
      st.compareConstant = Boolean(payload);
    },
    clearAll: () => ({
      pinnedKey: "",
      inspectedFragment: "",
      workbenchRows: null,
      selectedSlot: null,
      allowanceOverride: "",
      compareConstant: false,
    }),
  },
});

const store = configureStore({ reducer: workspaceSlice.reducer });

// ---------- Context & Helpers ----------
const FolioContext = createContext(null);

const pct = (n) => (100 * n).toFixed(1) + "%";
const fmt = (n, d = 3) => (typeof n === "number" ? n.toFixed(d) : "—");
const fact = (r) =>
  r.kind === "upper"
    ? `${r.a} in Dawn`
    : r.kind === "turned"
      ? `${r.a} reversed`
      : `${r.a} ${r.kind === "same" ? "same row as" : "precedes"} ${r.b}`;

function parseKeyToRows(key) {
  if (!key || !key.includes("/")) return null;
  const parts = key.split("/");
  if (parts.length !== 2) return null;
  return parts.map((row) =>
    row
      .split(".")
      .filter(Boolean)
      .map((tok) => ({
        id: tok.slice(0, -1),
        reverse: tok.endsWith("-"),
      })),
  );
}

function rowsToKey(rows) {
  if (!rows) return "";
  return rows
    .map((r) => r.map((t) => t.id + (t.reverse ? "-" : "+")).join("."))
    .join("/");
}

function defaultWorkbenchFromCollection(c) {
  const dawn = new Array(c.length).fill(null);
  const dusk = new Array(c.length).fill(null);
  const used = new Set();
  const fragA = c.fragments.find((f) => f.id === "A");
  const fragB = c.fragments.find((f) => f.id === "B");
  if (fragA) {
    dawn[0] = { id: "A", reverse: false };
    used.add("A");
  }
  if (fragB) {
    dusk[0] = { id: "B", reverse: false };
    used.add("B");
  }
  for (const f of c.fragments) {
    if (used.has(f.id)) continue;
    let placed = false;
    for (const col of f.slots) {
      if (!dawn[col]) {
        dawn[col] = { id: f.id, reverse: false };
        placed = true;
        break;
      }
      if (!dusk[col]) {
        dusk[col] = { id: f.id, reverse: false };
        placed = true;
        break;
      }
    }
    if (!placed) {
      const dIdx = dawn.findIndex((x) => !x);
      if (dIdx >= 0) dawn[dIdx] = { id: f.id, reverse: false };
      else {
        const uIdx = dusk.findIndex((x) => !x);
        if (uIdx >= 0) dusk[uIdx] = { id: f.id, reverse: false };
      }
    }
    used.add(f.id);
  }
  return [dawn, dusk];
}

// ---------- Custom Hook: Server & Historical Folio State ----------
function useFolio(id, historicalVersion, onExpired) {
  const [liveState, setLiveState] = useState(null);
  const [historicalState, setHistoricalState] = useState(null);
  const [status, setStatus] = useState("pending"); // accepted | pending | rejected | disconnected | expired-session
  const [statusText, setStatusText] = useState("Connecting to archive…");

  const fetchLive = useCallback(async () => {
    try {
      const data = await api("api/folio/" + id);
      setLiveState((old) =>
        old?.folio === data.folio && old.version > data.version ? old : data,
      );
      setStatus((prev) => (prev === "rejected" ? prev : "accepted"));
      setStatusText(`Synced live folio ${id} at v${data.version}`);
    } catch (e) {
      if (e.status === 401) {
        setStatus("expired-session");
        setStatusText("Session expired. Sign in again to continue.");
        onExpired();
      } else if (e.status === 0) {
        setStatus("disconnected");
        setStatusText("Disconnected from server. Retrying…");
      } else {
        setStatus("rejected");
        setStatusText(e.message);
      }
    }
  }, [id, onExpired]);

  useEffect(() => {
    setLiveState(null);
    setHistoricalState(null);
    if (historicalVersion !== null) {
      setStatus("pending");
      api(`api/folio/${id}?at=${historicalVersion}`)
        .then((data) => {
          setHistoricalState(data);
          setStatus("accepted");
          setStatusText(
            `Frozen historical view: ${id} at v${historicalVersion}`,
          );
        })
        .catch((e) => {
          if (e.status === 401) {
            setStatus("expired-session");
            onExpired();
          } else {
            setStatus("rejected");
            setStatusText(e.message);
          }
        });
      return undefined;
    }
    fetchLive();
    const timer = setInterval(fetchLive, 4000);
    return () => clearInterval(timer);
  }, [id, historicalVersion, fetchLive, onExpired]);

  const activeState = historicalVersion !== null ? historicalState : liveState;

  return {
    folio: activeState,
    liveState,
    setLiveState,
    status,
    setStatus,
    statusText,
    setStatusText,
    refresh: fetchLive,
  };
}

// ---------- Login Component (Preserves Destination) ----------
function Login({ onSuccess, expiredMessage }) {
  const [name, setName] = useState("curator");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(expiredMessage || "");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const info = await api("login", { name, password });
      sessionStorage.token = info.token;
      sessionStorage.role = info.role;
      onSuccess(info.role);
    } catch (x) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="container auth">
      <small>ROYAL ARCHIVE · THE TWO DEPOSITIONS</small>
      <h1>Palimpsest</h1>
      <p>
        One word survives between Dawn and Dusk. Sign in to operate the
        Conservation, Transcription, or Publication desk.
      </p>
      {expiredMessage && (
        <div className="status-banner status-expired" role="alert">
          <strong>[SESSION EXPIRED]</strong> {expiredMessage}
        </div>
      )}
      <form onSubmit={handleSubmit} aria-label="Archive Console Sign In">
        <label>
          Console Desk
          <select
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Console Desk"
          >
            <option value="curator">curator — Conservation Desk</option>
            <option value="examiner">examiner — Transcription Desk</option>
            <option value="historian">historian — Publication Desk</option>
          </select>
        </label>
        <label>
          Password
          <input
            required
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </label>
        <button type="submit" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
        {error && !expiredMessage && (
          <p role="alert" className="mt-2">
            {error}
          </p>
        )}
      </form>
    </main>
  );
}

// ---------- Finding Summary Strip ----------
function FindingPanel({ f, id, version, constantFinding }) {
  const wordCount = f.museumLabel
    ? f.museumLabel.trim().split(/\s+/).length
    : 0;

  return (
    <section aria-label="Archival Finding Summary">
      <div className="meta-strip">
        <span>
          <strong>Folio:</strong> {f.folio || id}
        </span>
        <span>
          <strong>Version:</strong> v{f.version ?? version}
        </span>
        <span>
          <strong>Model:</strong> {f.modelVersion}
        </span>
        <span>
          <strong>Collection:</strong> {f.collectionRevision}
        </span>
        <span>
          <strong>Box allowance:</strong> {f.allowanceUsed}
        </span>
      </div>

      {f.checks?.length > 0 && (
        <details>
          <summary>Minimum proof · all {f.checks.length} subsets</summary>
          <table>
            <thead>
              <tr>
                <th>Retained</th>
                <th>Denials</th>
                <th>Affirmations</th>
              </tr>
            </thead>
            <tbody>
              {f.checks.map((x) => (
                <tr key={x.ids.join(",")}>
                  <td>{x.ids.join(", ") || "Opening only"}</td>
                  <td>{x.negative}</td>
                  <td>{x.positive}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <div className="metrics">
        <div>
          <small>Archive finding</small>
          <strong className={`verdict-${f.verdict.toLowerCase()}`}>
            [{f.verdict.toUpperCase()}]
          </strong>
        </div>
        <div>
          <small>Physical arrangements</small>
          <strong>{f.total}</strong>
        </div>
        <div>
          <small>Distinct transcriptions</small>
          <strong>{f.distinctTranscriptions}</strong>
        </div>
        <div>
          <small>Denials / Affirmations</small>
          <strong>
            {f.negative} / {f.positive}
          </strong>
        </div>
        <div>
          <small>Opposing pairs (D × A)</small>
          <strong>{f.pairs}</strong>
        </div>
        <div>
          <small>Weight for denial</small>
          <strong>{f.confidence == null ? "—" : pct(f.confidence)}</strong>
        </div>
      </div>

      {constantFinding && (
        <div className="paper compact-callout">
          <strong>
            Constant-Model Comparison (Invariant vs Model-Dependent):
          </strong>{" "}
          Verdict remains <strong>{constantFinding.verdict}</strong> (
          {constantFinding.total} physical, {constantFinding.negative} denials /{" "}
          {constantFinding.positive} affirmations, {constantFinding.pairs} pairs
          — <em>invariant</em>). Denial weight shifts from{" "}
          <strong>{f.confidence == null ? "—" : pct(f.confidence)}</strong> to{" "}
          <strong>
            {constantFinding.confidence == null
              ? "—"
              : pct(constantFinding.confidence)}
          </strong>{" "}
          and top-ranked arrangement shifts from{" "}
          <code>{f.candidates[0]?.key || "none"}</code> to{" "}
          <code>{constantFinding.candidates[0]?.key || "none"}</code>.
        </div>
      )}

      {f.museumLabel && (
        <div className="paper label-box">
          <small>MUSEUM LABEL ({wordCount} / 90 WORDS MAX)</small>
          <p className="mb-0 mt-1">{f.museumLabel}</p>
        </div>
      )}

      {f.explanation?.kind === "decisive" && (
        <div className="paper explanation-box">
          <small>SMALLEST DEFENSIBLE EXPLANATION &amp; PROOF</small>
          <p className="mb-1 mt-1">
            <strong>Minimal decisive subset ({f.explanation.size}):</strong>{" "}
            {f.explanation.minimalSubset.length > 0
              ? f.explanation.minimalReadings
                  .map((r) => `${r.test}=${r.answer} (rev ${r.revision})`)
                  .join(", ")
              : "∅ (Empty subset — fixed physical rules & legacy cards alone establish finding)"}
          </p>
          <p className="mb-1 small-note">
            <strong>Minimality verified:</strong> Exhaustively checked all{" "}
            {f.explanation.minimalityEvidence.exhaustiveSmallerSubsetsChecked}{" "}
            smaller subset(s); none establishes {f.verdict}.
          </p>
          {f.proof && (
            <p className="mb-0 small-note">
              <strong>Reproducible proof:</strong> Checked{" "}
              {f.proof.totalPhysicalArrangementsChecked} physical arrangements (
              {f.proof.baseAdmissibleWithLegacyAllowance} legacy-admissible);{" "}
              <strong>0</strong> satisfy opposite claim ({f.proof.oppositeClaim}
              ). Independent verifier:{" "}
              <code>{f.proof.independentCheckCommand}</code>
            </p>
          )}
        </div>
      )}

      {f.explanation?.kind === "conflict" && (
        <div className="paper conflict-box" role="alert">
          <small>CONFLICT EXPLANATION (MUS vs MCS)</small>
          <p className="mb-1 mt-1">
            <strong>
              Minimal conflicting subset (MUS, size{" "}
              {f.explanation.conflictCoreSize}):
            </strong>{" "}
            {f.explanation.minimalConflictCore.length > 0
              ? f.explanation.minimalConflictReadings
                  .map((r) => `${r.test}=${r.answer}`)
                  .join(", ")
              : "∅ (Opening evidence alone is inconsistent)"}
          </p>
          <p className="mb-1">
            <strong>
              Minimal temporary withdrawal to restore consistency (MCS):
            </strong>{" "}
            {f.explanation.repairableByWithdrawal
              ? `${f.explanation.minimalWithdrawal.join(", ")} (size ${f.explanation.withdrawalSize}, restores ${f.explanation.restoredArrangementsCount} admissible arrangement(s))`
              : "No withdrawal of modern readings can repair it (opening evidence alone is inconsistent)."}
          </p>
          <p className="mb-0 small-note">{f.explanation.distinction}</p>
        </div>
      )}
    </section>
  );
}

// ---------- Witness Viewer with Word-to-Fragment Inspection & Box-Grouped Cards ----------
function WitnessCard({ code, title, diffAgainstNames, onInspectFrag }) {
  const { s, c, path, run, allowanceOverride } = useContext(FolioContext);
  const [item, setItem] = useState(null);

  useEffect(() => {
    if (!code) {
      setItem(null);
      return;
    }
    const body = { key: code, at: s.version };
    if (allowanceOverride !== "") body.allowance = Number(allowanceOverride);
    run(async () => {
      const res = await api(path + "/check", body);
      setItem(res.admitted ? res : res.arrangement);
    });
  }, [code, s.version, allowanceOverride, path]);

  const fragMap = useMemo(
    () => new Map(c.fragments.map((f) => [f.id, f])),
    [c.fragments],
  );
  if (!item) return null;

  return (
    <div className="paper">
      <div className="d-flex justify-content-between align-items-baseline flex-wrap gap-2">
        <small>
          {title || "WITNESS ARRANGEMENT"} ·{" "}
          {item.denied ? "[DENIAL: Q WITH N]" : "[AFFIRMATION: Q APART FROM N]"}
        </small>
        <code>{item.key}</code>
      </div>

      {item.names.map((rowNames, rIdx) => (
        <div key={rIdx} className="mt-2">
          <small>{rIdx === 0 ? "Dawn (Upper)" : "Dusk (Lower)"}</small>
          <div
            className="strip-row"
            role="list"
            aria-label={rIdx === 0 ? "Dawn strips" : "Dusk strips"}
          >
            {rowNames.map((tok, cIdx) => {
              const id = tok.slice(0, -1);
              const rev = tok.endsWith("-");
              const frag = fragMap.get(id);
              const changed =
                diffAgainstNames && diffAgainstNames[rIdx]?.[cIdx] !== tok;
              return (
                <button
                  key={`${rIdx}-${cIdx}`}
                  type="button"
                  className={`strip-chip ${changed ? "strip-diff" : ""}`}
                  onClick={() => onInspectFrag(id)}
                  title={`Inspect fragment ${id} (${frag?.marks})`}
                >
                  <span className="strip-id">
                    {tok} {rev ? "↻" : ""} {changed ? "≠ DIFF" : ""}
                  </span>
                  <span className="strip-words">{frag?.words || id}</span>
                </button>
              );
            })}
          </div>
          <p className="rendered-sentence">
            <strong>{rIdx === 0 ? "Dawn:" : "Dusk:"}</strong> {item.lines[rIdx]}
          </p>
        </div>
      ))}

      <details>
        <summary>
          Seam record (score {item.score.toFixed(4)}) · Disputed boxes:{" "}
          {item.disputedBoxes?.join(", ") || "none"}
        </summary>
        {item.disagreedByBox && Object.keys(item.disagreedByBox).length > 0 ? (
          <div className="mt-2">
            <small>DISAGREEING LEGACY CARDS BY BOX</small>
            {Object.entries(item.disagreedByBox).map(([box, cards]) => (
              <div key={box} className="box-group">
                <strong>Box {box}:</strong>{" "}
                {cards
                  .map(
                    (card) =>
                      `${fact(card)} (card says ${card.yes ? "yes" : "no"})`,
                  )
                  .join("; ")}
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 mb-1">All legacy catalogue boxes agree.</p>
        )}
        <table>
          <thead>
            <tr>
              <th>Seam</th>
              <th>Ink</th>
              <th>Fibres</th>
              <th>Gap</th>
              <th>p(join)</th>
              <th>ln(p)</th>
            </tr>
          </thead>
          <tbody>
            {item.seams.map((e, idx) => (
              <tr key={`${e.from}-${e.to}-${idx}`}>
                <td>
                  {e.from} → {e.to}
                </td>
                <td>{e.ink}</td>
                <td>{e.fibres}</td>
                <td>{e.gap}</td>
                <td>{pct(e.p)}</td>
                <td>{fmt(e.logP, 3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

// ---------- Interactive Fragment Workbench (Move, Swap, Flip, Keyboard + Check) ----------
function Workbench({ onCheckResult, onInspectFrag }) {
  const { c, s, path, run, allowanceOverride } = useContext(FolioContext);
  const workbenchRows = useSelector((st) => st.workbenchRows);
  const selectedSlot = useSelector((st) => st.selectedSlot);
  const dispatch = useDispatch();
  const [checkRes, setCheckRes] = useState(null);

  const fragMap = useMemo(
    () => new Map(c.fragments.map((f) => [f.id, f])),
    [c.fragments],
  );

  useEffect(() => {
    if (!workbenchRows) {
      const seedKey = s.finding.candidates[0]?.key;
      const parsed =
        parseKeyToRows(seedKey) || defaultWorkbenchFromCollection(c);
      dispatch(workspaceSlice.actions.setWorkbenchRows(parsed));
    }
  }, [workbenchRows, s.finding.candidates, c, dispatch]);

  if (!workbenchRows) return null;

  const currentKey = rowsToKey(workbenchRows);

  async function verifyManual() {
    const body = { key: currentKey, at: s.version };
    if (allowanceOverride !== "") body.allowance = Number(allowanceOverride);
    await run(async () => {
      const res = await api(path + "/check", body);
      setCheckRes(res);
      onCheckResult?.(res);
    });
  }

  return (
    <div className="paper workbench" aria-label="Interactive Strip Workbench">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
        <div>
          <small>INTERACTIVE RECONSTRUCTION WORKBENCH</small>
          <p className="mb-1 small-note">
            Click or press Enter on two strips to swap them; use ↻ Flip (or
            press R) to reverse turnable strips. Your choices stay intact even
            when a placement is rejected.
          </p>
        </div>
        <div>
          <button type="button" onClick={verifyManual}>
            Check arrangement
          </button>
          {s.finding.candidates[0] && (
            <button
              type="button"
              className="btn-secondary-arch"
              onClick={() => {
                dispatch(
                  workspaceSlice.actions.setWorkbenchRows(
                    parseKeyToRows(s.finding.candidates[0].key),
                  ),
                );
                setCheckRes(null);
              }}
            >
              Load top ranked
            </button>
          )}
        </div>
      </div>

      {workbenchRows.map((row, rIdx) => (
        <div key={rIdx} className="mt-2">
          <small>{rIdx === 0 ? "Dawn (Row 0)" : "Dusk (Row 1)"}</small>
          <div className="workbench-row">
            {row.map((tile, cIdx) => {
              const frag = fragMap.get(tile.id);
              const isSelected =
                selectedSlot &&
                selectedSlot.row === rIdx &&
                selectedSlot.col === cIdx;
              const left = frag.marks[tile.reverse ? 1 : 0];
              const right = frag.marks[tile.reverse ? 0 : 1];
              return (
                <div
                  key={`${rIdx}-${cIdx}`}
                  className={`wb-slot ${isSelected ? "wb-selected" : ""}`}
                >
                  <button
                    type="button"
                    className="wb-card"
                    aria-pressed={Boolean(isSelected)}
                    aria-label={`${rIdx === 0 ? "Dawn" : "Dusk"} column ${cIdx}: fragment ${tile.id} (${tile.reverse ? "reversed" : "photographed"}), words "${frag.words}", edges ${left} to ${right}`}
                    onClick={() => {
                      dispatch(
                        workspaceSlice.actions.selectSlot({
                          row: rIdx,
                          col: cIdx,
                        }),
                      );
                      onInspectFrag(tile.id);
                    }}
                    onKeyDown={(e) => {
                      if ((e.key === "r" || e.key === "R") && frag.turn) {
                        e.preventDefault();
                        dispatch(
                          workspaceSlice.actions.flipSlot({
                            row: rIdx,
                            col: cIdx,
                          }),
                        );
                      }
                    }}
                  >
                    <span className="wb-meta">
                      col {cIdx} · {tile.id}
                      {tile.reverse ? "-" : "+"} [{left}|{right}]
                    </span>
                    <span className="wb-words">{frag.words}</span>
                    {isSelected && <span className="wb-badge">SELECTED</span>}
                  </button>
                  {frag.turn && (
                    <button
                      type="button"
                      className="wb-flip"
                      aria-label={`Reverse fragment ${tile.id}`}
                      onClick={() =>
                        dispatch(
                          workspaceSlice.actions.flipSlot({
                            row: rIdx,
                            col: cIdx,
                          }),
                        )
                      }
                    >
                      ↻ Flip
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <div className="mt-2">
        <small>TEXT EQUIVALENT OF PHYSICAL LAYOUT</small>
        <pre className="layout-text" aria-live="polite">
          {`Key:  ${currentKey}\nDawn: ${workbenchRows[0]
            .map(
              (t) =>
                `${t.id}${t.reverse ? "-" : "+"}(${fragMap.get(t.id).words})`,
            )
            .join(" · ")}\nDusk: ${workbenchRows[1]
            .map(
              (t) =>
                `${t.id}${t.reverse ? "-" : "+"}(${fragMap.get(t.id).words})`,
            )
            .join(" · ")}`}
        </pre>
      </div>

      {checkRes && (
        <div
          className={checkRes.admitted ? "check-ok" : "check-fail"}
          role="status"
        >
          {checkRes.admitted ? (
            <strong>
              ✓ ADMITTED — Arrangement {checkRes.key} satisfies all physical
              seams, box allowance, and active readings (score{" "}
              {checkRes.score.toFixed(4)}).
            </strong>
          ) : (
            <div>
              <strong>
                ✗ REJECTED — Your draft was preserved; violated constraints:
              </strong>
              <ul className="mb-0 mt-1">
                {checkRes.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- Reading Table Route ----------
function ReadingTable() {
  const {
    c,
    s,
    id,
    path,
    run,
    allowanceOverride,
    compareConstant,
    effectiveFinding,
    constantFinding,
  } = useContext(FolioContext);
  const pinnedKey = useSelector((st) => st.pinnedKey);
  const inspectedFragment = useSelector((st) => st.inspectedFragment);
  const dispatch = useDispatch();
  const [selectedKey, setSelectedKey] = useState("");
  const [manualText, setManualText] = useState("");
  const [manualNotice, setManualNotice] = useState(null);

  const f = effectiveFinding || s.finding;

  const choices = useMemo(
    () =>
      Array.from(
        new Set(
          [
            ...f.candidates.map((t) => t.key),
            f.contrast,
            f.strongestDenial?.key,
            f.strongestAffirmation?.key,
          ].filter(Boolean),
        ),
      ),
    [f],
  );

  const activeKey =
    selectedKey && choices.includes(selectedKey)
      ? selectedKey
      : choices[0] || "";
  const activeParsed = useMemo(() => parseKeyToRows(activeKey), [activeKey]);
  const pinnedParsed = useMemo(() => parseKeyToRows(pinnedKey), [pinnedKey]);

  const inspectedObj = c.fragments.find((x) => x.id === inspectedFragment);
  const constrainingCards = inspectedObj
    ? c.cards.filter(
        (card) => card.a === inspectedObj.id || card.b === inspectedObj.id,
      )
    : [];
  const constrainingTests = inspectedObj
    ? c.tests.filter((t) => t.a === inspectedObj.id || t.b === inspectedObj.id)
    : [];

  return (
    <>
      <div className="research-bar">
        <label>
          Temporary box allowance (read-only research)
          <select
            aria-label="Temporary box allowance"
            value={allowanceOverride}
            onChange={(e) =>
              dispatch(
                workspaceSlice.actions.setAllowanceOverride(e.target.value),
              )
            }
          >
            <option value="">Collection default ({c.allowance})</option>
            <option value="0">0 disputed boxes</option>
            <option value="1">1 disputed box</option>
            <option value="2">2 disputed boxes</option>
            <option value="3">3 disputed boxes</option>
          </select>
        </label>
        <label className="checkbox-inline">
          <input
            type="checkbox"
            checked={compareConstant}
            onChange={(e) =>
              dispatch(
                workspaceSlice.actions.setCompareConstant(e.target.checked),
              )
            }
          />
          Compare with constant baseline model
        </label>
      </div>

      <FindingPanel
        f={f}
        id={id}
        version={s.version}
        constantFinding={compareConstant ? constantFinding : null}
      />

      <div className="row g-4">
        <section className="col-lg-7">
          <h2>Ranked Reconstructions &amp; Comparison</h2>
          {f.candidates.length > 0 ? (
            <>
              <div className="table-responsive">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Arrangement</th>
                      <th>Reading</th>
                      <th>Score</th>
                      <th>Weight</th>
                      <th>Boxes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {f.candidates.slice(0, 6).map((cand, idx) => (
                      <tr
                        key={cand.key}
                        className={cand.key === activeKey ? "row-active" : ""}
                      >
                        <td>{idx + 1}</td>
                        <td>
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => setSelectedKey(cand.key)}
                          >
                            <code>{cand.key}</code>
                          </button>
                        </td>
                        <td>{cand.denied ? "Denied (Q+N)" : "Affirmed"}</td>
                        <td>{fmt(cand.score, 3)}</td>
                        <td>{pct(cand.weight)}</td>
                        <td>{cand.disputedBoxes.join(", ") || "none"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="d-flex flex-wrap gap-2 mt-2">
                <label className="flex-grow-1">
                  Inspect candidate
                  <select
                    value={activeKey}
                    onChange={(e) => setSelectedKey(e.target.value)}
                  >
                    {choices.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    dispatch(workspaceSlice.actions.setPinned(activeKey))
                  }
                >
                  Pin for comparison
                </button>
                {f.contrast && (
                  <button
                    type="button"
                    onClick={() => {
                      dispatch(workspaceSlice.actions.setPinned(f.contrast));
                    }}
                  >
                    Challenge with opposing reading
                  </button>
                )}
              </div>

              <WitnessCard
                code={activeKey}
                title="SELECTED READING"
                diffAgainstNames={
                  pinnedParsed
                    ? pinnedParsed.map((r) =>
                        r.map((t) => t.id + (t.reverse ? "-" : "+")),
                      )
                    : null
                }
                onInspectFrag={(fid) =>
                  dispatch(workspaceSlice.actions.setInspectedFragment(fid))
                }
              />

              {pinnedKey && (
                <>
                  <div className="d-flex justify-content-between align-items-center">
                    <h3>Pinned Comparison</h3>
                    <button
                      type="button"
                      className="btn-secondary-arch"
                      onClick={() =>
                        dispatch(workspaceSlice.actions.setPinned(""))
                      }
                    >
                      Clear pin
                    </button>
                  </div>
                  <WitnessCard
                    code={pinnedKey}
                    title="PINNED OPPOSING / COMPARISON READING"
                    diffAgainstNames={
                      activeParsed
                        ? activeParsed.map((r) =>
                            r.map((t) => t.id + (t.reverse ? "-" : "+")),
                          )
                        : null
                    }
                    onInspectFrag={(fid) =>
                      dispatch(workspaceSlice.actions.setInspectedFragment(fid))
                    }
                  />
                </>
              )}

              {f.comparison && (
                <details className="mt-2">
                  <summary>
                    Strongest Denial vs Strongest Affirmation —{" "}
                    {f.comparison.changedPositions.length} changed strip(s),
                    score diff {fmt(f.comparison.scoreDiff, 4)}
                  </summary>
                  <p className="mt-2 mb-1 small-note">
                    <strong>Changed positions:</strong>{" "}
                    {f.comparison.changedPositions
                      .map(
                        (p) =>
                          `${p.row}[${p.col}]: ${p.first} (${p.firstWords}) ≠ ${p.second} (${p.secondWords})`,
                      )
                      .join("; ")}
                  </p>
                  <p className="mb-1 small-note">
                    <strong>Constraining cards:</strong>{" "}
                    {f.comparison.constrainingCards
                      .map(
                        (card) =>
                          `${card.box}: ${fact(card)}=${card.yes ? "yes" : "no"}`,
                      )
                      .join("; ") || "none"}
                  </p>
                  <table>
                    <thead>
                      <tr>
                        <th>Row</th>
                        <th>Denial Seam</th>
                        <th>Affirmation Seam</th>
                        <th>Δ ln(p)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {f.comparison.seamDifferences.slice(0, 6).map((sd, i) => (
                        <tr key={i}>
                          <td>{sd.row}</td>
                          <td>
                            {sd.firstSeam} ({fmt(sd.firstLogP, 3)})
                          </td>
                          <td>
                            {sd.secondSeam} ({fmt(sd.secondLogP, 3)})
                          </td>
                          <td>{fmt(sd.logPDiff, 3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              )}
            </>
          ) : (
            <p className="paper">
              No surviving physical arrangements match the active evidence.
            </p>
          )}

          <Workbench
            onInspectFrag={(fid) =>
              dispatch(workspaceSlice.actions.setInspectedFragment(fid))
            }
          />

          <form
            className="mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                const body = { key: manualText, at: s.version };
                if (allowanceOverride !== "")
                  body.allowance = Number(allowanceOverride);
                const data = await api(path + "/check", body);
                setManualNotice(data);
                if (data.admitted && data.key) {
                  setSelectedKey(data.key);
                  dispatch(
                    workspaceSlice.actions.setWorkbenchRows(
                      parseKeyToRows(data.key),
                    ),
                  );
                }
              });
            }}
          >
            <label>
              Direct arrangement key check
              <input
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                placeholder="A+.Q+.D+.N+.O+.H+/B+.W+.E+.I+.P+.G+"
                required
              />
            </label>
            <button type="submit">Check key</button>
            {manualNotice && (
              <span className="ms-2" role="status">
                {manualNotice.admitted
                  ? "✓ Admitted"
                  : `✗ Rejected: ${manualNotice.errors.join(" | ")}`}
              </span>
            )}
          </form>
        </section>

        <aside className="col-lg-5">
          <h2>Physical Fragment Tray</h2>
          <p className="small-note">
            Click any strip (or word in a reading) to inspect its marks,
            permitted columns, instrument readings, and constraining evidence.
          </p>
          <div className="tray">
            {c.fragments.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`tray-btn ${inspectedFragment === t.id ? "tray-selected" : ""}`}
                onClick={() =>
                  dispatch(workspaceSlice.actions.setInspectedFragment(t.id))
                }
              >
                <small>
                  {t.id} · [{t.marks}] {t.turn ? "↻" : "🔒"} · cols{" "}
                  {t.slots.join(",")}
                </small>
                <span>{t.words}</span>
              </button>
            ))}
          </div>

          {inspectedObj && (
            <div className="paper" aria-label="Fragment Inspector">
              <small>FRAGMENT INSPECTOR · {inspectedObj.id}</small>
              <h3>
                {inspectedObj.id}: &ldquo;{inspectedObj.words}&rdquo;
              </h3>
              <p className="mb-1">
                <strong>Marks:</strong> left{" "}
                <code>{inspectedObj.marks[0]}</code>, right{" "}
                <code>{inspectedObj.marks[1]}</code> ·{" "}
                <strong>Turnable:</strong>{" "}
                {inspectedObj.turn ? "Yes (↻)" : "No"}
              </p>
              <p className="mb-1">
                <strong>Permitted columns:</strong>{" "}
                {inspectedObj.slots.join(", ")} · <strong>Readings:</strong> ink{" "}
                {inspectedObj.ink}, fibres {inspectedObj.fibres}, level{" "}
                {inspectedObj.level}
              </p>
              <p className="mb-1">
                <strong>Constraining legacy cards:</strong>{" "}
                {constrainingCards.length > 0
                  ? constrainingCards
                      .map(
                        (r) =>
                          `[${r.box}] ${fact(r)} = ${r.yes ? "yes" : "no"}`,
                      )
                      .join("; ")
                  : "None"}
              </p>
              <p className="mb-0">
                <strong>Constraining inspections:</strong>{" "}
                {constrainingTests.length > 0
                  ? constrainingTests
                      .map((t) => {
                        const rec = s.readings.find((r) => r.test === t.id);
                        return `${t.id} (${fact(t)})${rec ? ` → ${rec.answer} rev ${rec.revision}` : " [unrecorded]"}`;
                      })
                      .join("; ")
                  : "None"}
              </p>
            </div>
          )}

          <h3>Legacy Catalogue Cards</h3>
          {c.cards.map((r, i) => (
            <p key={i} className="mb-1">
              <b>[{r.box}]</b> {fact(r)} →{" "}
              <strong>{r.yes ? "yes" : "no"}</strong>
            </p>
          ))}
        </aside>
      </div>
    </>
  );
}

// ---------- Policy Branch Renderer (Expandable Next 2 Levels) ----------
function PolicyBranchList({ branches, level = 1 }) {
  return (
    <div className={`policy-level policy-level-${level}`}>
      {branches.map((b) => (
        <div
          key={b.answer}
          className={`branch-item ${b.answer === "blank" ? "branch-blank" : ""}`}
        >
          <p className="mb-1">
            <strong>{b.answer.toUpperCase()}</strong> (p={pct(b.probability)}) →{" "}
            {b.size} arrangements, {b.pairs} immediate pairs, budget left{" "}
            {b.nextBudget}, blank left: {b.blankRemaining ? "yes" : "no"} ·{" "}
            <strong>Next best: {b.recommendedNext}</strong> (worst {b.worst},
            exp {fmt(b.expected, 2)}, expCost {fmt(b.expectedCost, 2)})
          </p>
          {b.nextChoices && b.nextChoices.length > 0 && level < 3 && (
            <details>
              <summary>
                Expand Level {level + 1} policy ({b.nextChoices.length} options)
              </summary>
              {b.nextChoices.map((nc) => (
                <div key={nc.id} className="mt-1 ps-2 border-start">
                  <strong>{nc.id}</strong> — worst {nc.worst}, exp{" "}
                  {fmt(nc.expected, 2)}, expCost {fmt(nc.expectedCost, 2)}
                  {nc.branches && nc.branches.length > 0 && level < 2 && (
                    <PolicyBranchList
                      branches={nc.branches}
                      level={level + 1}
                    />
                  )}
                </div>
              ))}
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- Conservation & Inspections Route (/lab) ----------
function ConservationLab() {
  const { s, c, id, path, role, send, run, isHistorical } =
    useContext(FolioContext);
  const [guide, setGuide] = useState(null);
  const [revTest, setRevTest] = useState("");
  const [revAnswer, setRevAnswer] = useState("yes");
  const [revReason, setRevReason] = useState("");

  const revisableReadings = useMemo(
    () => s.readings.filter((r) => r.answer !== "blank"),
    [s.readings],
  );

  useEffect(() => {
    if (revisableReadings.length > 0) {
      const target =
        revisableReadings.find((r) => r.test === revTest) ||
        revisableReadings[0];
      setRevTest(target.test);
      setRevAnswer(target.answer === "yes" ? "no" : "yes");
    }
  }, [revisableReadings]);

  useEffect(() => {
    run(async () =>
      setGuide(await api(`${path}/plan?at=${s.version}&depth=2`)),
    );
  }, [s.version, path]);

  const blankUsed = s.readings.some((r) => r.answer === "blank");

  return (
    <>
      <FindingPanel f={s.finding} id={id} version={s.version} />

      <div className="row g-4">
        <section className="col-lg-7">
          <h2>Conservation &amp; Transcription Desk</h2>

          <div className="paper">
            <div className="d-flex flex-wrap gap-2 align-items-center justify-content-between">
              <div>
                <strong>Phase:</strong> {s.phase} ·{" "}
                <strong>Credits remaining:</strong> {s.budget} / {c.budget} ·{" "}
                <strong>Blank allowance:</strong>{" "}
                {blankUsed ? "0 (Exhausted)" : "1 remaining"}
              </div>
              {!isHistorical && (
                <div className="d-flex flex-wrap gap-1">
                  {role === "curator" && s.phase === "Sealed" && (
                    <button
                      type="button"
                      onClick={() => send({ action: "open" })}
                    >
                      Open folio for Study
                    </button>
                  )}
                  {role === "curator" && s.phase === "Study" && (
                    <button
                      type="button"
                      onClick={() => send({ action: "submit" })}
                    >
                      Submit for Review
                    </button>
                  )}
                  {role === "historian" && s.phase === "Review" && (
                    <button
                      type="button"
                      onClick={() => send({ action: "publish" })}
                    >
                      Publish Finding
                    </button>
                  )}
                </div>
              )}
            </div>
            <p className="mb-0 mt-2 small-note">
              <strong>Available patches:</strong>{" "}
              {s.patches?.available.join(", ") || "none"} |{" "}
              <strong>Consumed patches:</strong>{" "}
              {s.patches?.consumed.join(", ") || "none"}
            </p>
          </div>

          {s.pending && (
            <div className="paper pending-box">
              <h3>Pending Inspection · {s.pending}</h3>
              <p className="mb-2">
                {fact(c.tests.find((t) => t.id === s.pending))}
              </p>
              {!isHistorical && role === "examiner" ? (
                <div className="d-flex flex-wrap gap-2">
                  {["yes", "no", "blank"].map((answer) => (
                    <button
                      key={answer}
                      type="button"
                      disabled={answer === "blank" && blankUsed}
                      onClick={() =>
                        send({ action: "record", test: s.pending, answer })
                      }
                    >
                      Record {answer}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mb-0 small-note">
                  Waiting for Examiner desk to record reading for {s.pending}.
                </p>
              )}
            </div>
          )}

          <div className="table-responsive">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Question</th>
                  <th>Patches</th>
                  <th>Cost</th>
                  <th>Status / Action</th>
                </tr>
              </thead>
              <tbody>
                {c.tests.map((t) => {
                  const rec = s.readings.find((r) => r.test === t.id);
                  const isPending = s.pending === t.id;
                  const canAuth =
                    !isHistorical &&
                    s.phase === "Study" &&
                    role === "curator" &&
                    s.available.includes(t.id);
                  return (
                    <tr key={t.id}>
                      <td>
                        <strong>{t.id}</strong>
                      </td>
                      <td>{fact(t)}</td>
                      <td>{t.patches.join(", ")}</td>
                      <td>{t.cost}</td>
                      <td>
                        {rec ? (
                          <span>
                            <strong>{rec.answer}</strong> (rev {rec.revision})
                          </span>
                        ) : isPending ? (
                          <span>[PENDING]</span>
                        ) : canAuth ? (
                          <button
                            type="button"
                            onClick={() =>
                              send({ action: "authorise", test: t.id })
                            }
                          >
                            Authorise {t.id}
                          </button>
                        ) : (
                          <span>Unavailable</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!isHistorical &&
            role === "examiner" &&
            s.phase === "Study" &&
            revisableReadings.length > 0 && (
              <form
                className="paper mt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  send({
                    action: "revise",
                    test: revTest,
                    answer: revAnswer,
                    reason: revReason.trim(),
                  });
                  setRevReason("");
                }}
              >
                <h3>Transcript Revision (Appeal Rule)</h3>
                <p className="small-note">
                  Only nonblank readings may be revised, and must flip to the
                  opposite answer with a nonempty reason. No credits or patches
                  are consumed.
                </p>
                <div className="row g-2">
                  <div className="col-sm-4">
                    <label>
                      Reading
                      <select
                        value={revTest}
                        onChange={(e) => {
                          const nextT = e.target.value;
                          setRevTest(nextT);
                          const cur = revisableReadings.find(
                            (r) => r.test === nextT,
                          );
                          if (cur)
                            setRevAnswer(cur.answer === "yes" ? "no" : "yes");
                        }}
                      >
                        {revisableReadings.map((r) => (
                          <option key={r.test} value={r.test}>
                            {r.test} (now {r.answer})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="col-sm-3">
                    <label>
                      Corrected Answer
                      <select
                        value={revAnswer}
                        onChange={(e) => setRevAnswer(e.target.value)}
                      >
                        <option value="yes">yes</option>
                        <option value="no">no</option>
                      </select>
                    </label>
                  </div>
                  <div className="col-sm-5">
                    <label>
                      Reason
                      <input
                        value={revReason}
                        onChange={(e) => setRevReason(e.target.value)}
                        required
                        placeholder="e.g. Second reading of archived image"
                      />
                    </label>
                  </div>
                </div>
                <button type="submit" className="mt-2">
                  Record Revision
                </button>
              </form>
            )}
        </section>

        <aside className="col-lg-5">
          <h2>Exact Inspection Planner</h2>
          {guide?.suspended ? (
            <div className="paper conflict-box">
              <strong>[PLANNING SUSPENDED]</strong> {guide.reason}
            </div>
          ) : guide ? (
            <>
              <div className="paper">
                <small>PREFERRED DECISION</small>
                <h3>
                  {guide.recommended?.id || "STOP"}{" "}
                  {guide.recommended?.id !== "STOP" &&
                    `(cost ${guide.recommended?.cost})`}
                </h3>
                <p className="mb-1">
                  <strong>Worst pairs:</strong> {guide.recommended?.worst} ·{" "}
                  <strong>Expected pairs:</strong>{" "}
                  {fmt(guide.recommended?.expected, 3)} ·{" "}
                  <strong>Expected cost:</strong>{" "}
                  {fmt(guide.recommended?.expectedCost, 3)}
                </p>
                <p className="mb-0 small-note">
                  {guide.states} distinct states examined in {guide.runtimeMs}{" "}
                  ms · Blank allowance:{" "}
                  {guide.blankRemaining ? "available (p=0.20)" : "used (p=0)"}
                </p>
              </div>

              {guide.choices.map((ch, idx) => (
                <details key={ch.id} open={idx === 0}>
                  <summary>
                    <strong>
                      {idx === 0 ? "★ " : ""}
                      {ch.id}
                    </strong>{" "}
                    — worst {ch.worst} | exp {fmt(ch.expected, 2)} | expCost{" "}
                    {fmt(ch.expectedCost, 2)}
                  </summary>
                  {ch.branches.length > 0 ? (
                    <PolicyBranchList branches={ch.branches} level={1} />
                  ) : (
                    <p className="small-note mb-0">
                      Stop immediately with {ch.worst} remaining opposing pairs
                      and 0 additional cost.
                    </p>
                  )}
                </details>
              ))}
            </>
          ) : (
            <p>Computing exact policy…</p>
          )}
        </aside>
      </div>
    </>
  );
}

// ---------- Journal & Historical Replay Route (/ledger) ----------
function JournalLedger() {
  const { s, id, path, run, isHistorical, selectVersion } =
    useContext(FolioContext);
  const [events, setEvents] = useState([]);
  const [preview, setPreview] = useState(null);
  const [omittedTest, setOmittedTest] = useState("");
  const [pkgUrl, setPkgUrl] = useState("");

  useEffect(() => {
    run(async () => setEvents(await api(path + "/events")));
  }, [s.version, path]);

  const revisions = useMemo(
    () => events.filter((e) => e.command.action === "revise"),
    [events],
  );

  async function downloadEvidencePackage() {
    await run(async () => {
      const pkg = await api(`${path}/evidence?at=${s.version}`);
      const blob = new Blob([JSON.stringify(pkg, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      setPkgUrl(url);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${id}-v${s.version}-evidence-package.json`;
      a.click();
    });
  }

  return (
    <>
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
        <h2>
          Archival Ledger · {id} · v{s.version}
          {isHistorical ? " [FROZEN HISTORICAL]" : " [LIVE]"}
        </h2>
        <div className="d-flex flex-wrap gap-2">
          {isHistorical && (
            <button type="button" onClick={() => selectVersion(null)}>
              Return to live view
            </button>
          )}
          <button type="button" onClick={downloadEvidencePackage}>
            Export Portable Evidence Package
          </button>
          <a
            className="btn-link-arch"
            download={`${id}-journal.json`}
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(events, null, 2))
            }
          >
            Export Journal JSON
          </a>
          <button type="button" onClick={() => window.print()}>
            Print Finding
          </button>
        </div>
      </div>

      {revisions.length > 0 && (
        <div
          className="paper revision-highlight"
          aria-label="Superseded Transcripts"
        >
          <small>
            SUPERSEDED TRANSCRIPTS &amp; APPEALS ({revisions.length})
          </small>
          {revisions.map((ev) => {
            const priorRecord = events
              .filter(
                (x) =>
                  x.version < ev.version &&
                  (x.command.action === "record" ||
                    x.command.action === "revise") &&
                  x.command.test === ev.command.test,
              )
              .at(-1);
            return (
              <div key={ev.seq} className="mt-2">
                <span className="badge-superseded">[SUPERSEDED]</span>{" "}
                <strong>{ev.command.test}</strong>:{" "}
                <del>{priorRecord?.command.answer || "prior"}</del> →{" "}
                <strong>{ev.command.answer}</strong> at v{ev.version} by{" "}
                {ev.actor} — <em>Reason: &ldquo;{ev.command.reason}&rdquo;</em>{" "}
                {priorRecord && (
                  <button
                    type="button"
                    className="link-btn ms-2"
                    onClick={() => selectVersion(priorRecord.version)}
                  >
                    View v{priorRecord.version} (before)
                  </button>
                )}
                <button
                  type="button"
                  className="link-btn ms-2"
                  onClick={() => selectVersion(ev.version)}
                >
                  View v{ev.version} (after)
                </button>
              </div>
            );
          })}
        </div>
      )}

      <FindingPanel f={s.finding} id={id} version={s.version} />

      <div className="row g-4">
        <section className="col-md-6">
          <h3>Durable Journal ({events.length} decisions)</h3>
          <div className="mb-2">
            <button
              type="button"
              className={s.version === 0 ? "btn-active" : ""}
              onClick={() => selectVersion(0)}
            >
              v0 (Opening)
            </button>
          </div>
          {events.map((e) => {
            const isRev = e.command.action === "revise";
            return (
              <div
                key={e.seq}
                className={`journal-row ${isRev ? "journal-revise" : ""}`}
              >
                <button
                  type="button"
                  className={s.version === e.version ? "btn-active" : ""}
                  onClick={() => selectVersion(e.version)}
                >
                  v{e.version}
                </button>{" "}
                <strong>{e.actor}</strong> · <code>{e.command.action}</code>{" "}
                {e.command.test || ""} {e.command.answer || ""}{" "}
                {isRev && <span className="badge-superseded">[REVISION]</span>}
                {e.command.reason && (
                  <div className="small-note">
                    Reason: &ldquo;{e.command.reason}&rdquo;
                  </div>
                )}
                <div className="small-note">
                  key={e.key.slice(0, 12)}… · {e.collectionRevision} ·{" "}
                  {e.modelVersion} · {e.at} · Request {e.request}
                </div>
              </div>
            );
          })}
        </section>

        <section className="col-md-6">
          <h3>Active Readings at v{s.version} (Read-Only Withdrawal)</h3>
          {s.readings.length === 0 ? (
            <p className="small-note">No readings recorded at this version.</p>
          ) : (
            s.readings.map((r) => (
              <div key={r.test} className="journal-row">
                <strong>{r.test}</strong> · {r.answer} · rev {r.revision}
                {r.reason && (
                  <div className="small-note">
                    Latest revision reason: &ldquo;{r.reason}&rdquo;
                  </div>
                )}
                <button
                  type="button"
                  className="mt-1"
                  onClick={() =>
                    run(async () => {
                      setOmittedTest(r.test);
                      setPreview(
                        await api(
                          `${path}/analysis?at=${s.version}&omit=${r.test}`,
                        ),
                      );
                    })
                  }
                >
                  Preview without {r.test} (read-only)
                </button>
              </div>
            ))
          )}
          {preview && (
            <div className="paper mt-3">
              <div className="d-flex justify-content-between align-items-center">
                <small>
                  TEMPORARY READ-ONLY COMPARISON (OMITTING {omittedTest})
                </small>
                <button
                  type="button"
                  className="btn-secondary-arch"
                  onClick={() => setPreview(null)}
                >
                  Close preview
                </button>
              </div>
              <p className="small-note mb-2">
                Withdrawing evidence for comparison never restores consumed
                patches, refunds credits, or modifies the official folio.
              </p>
              <FindingPanel f={preview} id={id} version={s.version} />
            </div>
          )}
          {pkgUrl && <span className="visually-hidden">Package ready</span>}
        </section>
      </div>
    </>
  );
}

// ---------- Main Authenticated Desk Shell ----------
function DeskShell({ role, onLogout, onExpired }) {
  const params = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();

  const query = new URLSearchParams(location.search);
  const urlFolio = params.folioId || query.get("folio");
  const cut = params.version ?? query.get("at");
  const urlVersion = cut != null && /^\d+$/.test(cut) ? Number(cut) : null;

  const [id, setId] = useState(urlFolio || localStorage.folio || "citadel");
  const [folioInput, setFolioInput] = useState(id);
  const [historicalVersion, setHistoricalVersion] = useState(urlVersion);
  const [collectionData, setCollectionData] = useState(null);
  const [actionMsg, setActionMsg] = useState("");
  const [effectiveFinding, setEffectiveFinding] = useState(null);
  const [constantFinding, setConstantFinding] = useState(null);

  const allowanceOverride = useSelector((st) => st.allowanceOverride);
  const compareConstant = useSelector((st) => st.compareConstant);

  useEffect(() => {
    if (urlFolio && urlFolio !== id) {
      setId(urlFolio);
      setFolioInput(urlFolio);
      localStorage.folio = urlFolio;
    }
    setHistoricalVersion(urlVersion);
  }, [urlFolio, urlVersion]);

  const {
    folio: s,
    setLiveState,
    status,
    setStatus,
    statusText,
    setStatusText,
    refresh,
  } = useFolio(id, historicalVersion, onExpired);

  const path = "api/folio/" + id;
  const isHistorical = historicalVersion !== null;

  const run = useCallback(
    async (fn) => {
      try {
        setActionMsg("");
        await fn();
      } catch (e) {
        if (e.status === 401) {
          setStatus("expired-session");
          onExpired();
        } else if (e.status === 0) {
          setStatus("disconnected");
          setActionMsg(e.message);
        } else {
          setStatus("rejected");
          setActionMsg(e.message);
        }
      }
    },
    [onExpired, setStatus],
  );

  useEffect(() => {
    run(async () => setCollectionData(await api("api/collection")));
  }, [run]);

  // Fetch temporary research views when allowance override or constant model comparison changes
  useEffect(() => {
    if (!s) return;
    if (allowanceOverride === "") {
      setEffectiveFinding(null);
    } else {
      api(`${path}/analysis?at=${s.version}&allowance=${allowanceOverride}`)
        .then(setEffectiveFinding)
        .catch(() => setEffectiveFinding(null));
    }
  }, [s?.version, path, allowanceOverride]);

  useEffect(() => {
    if (!s || !compareConstant) {
      setConstantFinding(null);
      return;
    }
    const allowQ =
      allowanceOverride !== "" ? `&allowance=${allowanceOverride}` : "";
    api(`${path}/analysis?at=${s.version}&model=constant${allowQ}`)
      .then(setConstantFinding)
      .catch(() => setConstantFinding(null));
  }, [s?.version, path, compareConstant, allowanceOverride]);

  const [retry, hold] = useState(null);
  useEffect(() => {
    hold(null);
    dispatch(workspaceSlice.actions.clearAll());
    setEffectiveFinding(null);
    setConstantFinding(null);
  }, [id, historicalVersion]);
  const send = useCallback(
    (body) =>
      run(async () => {
        setStatus("pending");
        setStatusText(`Submitting ${body.action}…`);
        if (isHistorical) return;
        const cmd = body.key
          ? body
          : { ...body, version: s.version, key: crypto.randomUUID() };
        let next;
        try {
          next = await api(path, cmd);
          hold(null);
        } catch (e) {
          hold(e.status === 0 || e.status >= 500 ? cmd : null);
          throw e;
        }
        setLiveState((old) => (old && old.version > next.version ? old : next));
        setStatus("accepted");
        setStatusText(
          `Accepted ${body.action} → ${id} v${next.version} (${next.phase})`,
        );
      }),
    [
      path,
      s?.version,
      id,
      isHistorical,
      run,
      setLiveState,
      setStatus,
      setStatusText,
    ],
  );

  const selectVersion = useCallback(
    (v) => {
      setHistoricalVersion(v);
      if (v === null) navigate(`/folio/${id}/ledger`);
      else navigate(`/folio/${id}/v/${v}`);
    },
    [id, navigate],
  );

  const activeSection = location.pathname.endsWith("/lab")
    ? "lab"
    : location.pathname.endsWith("/ledger")
      ? "ledger"
      : "table";

  return (
    <main className="container py-3">
      <header>
        <div className="d-flex align-items-center gap-2 flex-wrap">
          <b>PALIMPSEST · {role.toUpperCase()} DESK</b>
          <span className={`status-pill status-${status}`}>
            [{status.toUpperCase()}]
          </span>
        </div>

        <form
          className="d-flex align-items-center gap-1 flex-wrap"
          onSubmit={(e) => {
            e.preventDefault();
            const clean = folioInput.trim().toLowerCase();
            if (!/^[a-z0-9-]{1,40}$/.test(clean)) return;
            localStorage.folio = clean;
            setId(clean);
            setHistoricalVersion(null);
            dispatch(workspaceSlice.actions.clearAll());
            navigate(`/folio/${clean}`);
          }}
        >
          <input
            aria-label="Folio identifier"
            value={folioInput}
            onChange={(e) => setFolioInput(e.target.value)}
            pattern="[a-z0-9\-]{1,40}"
            required
          />
          <button type="submit">Load Folio</button>
        </form>

        <button type="button" onClick={onLogout}>
          Sign out
        </button>
      </header>

      <nav aria-label="Archive Console Navigation">
        <NavLink
          to={`/folio/${id}${isHistorical ? "?at=" + historicalVersion : ""}`}
          end
          className={activeSection === "table" ? "active" : ""}
        >
          Reading Table
        </NavLink>
        <NavLink
          to={`/folio/${id}/lab${isHistorical ? "?at=" + historicalVersion : ""}`}
          className={activeSection === "lab" ? "active" : ""}
        >
          Inspections
        </NavLink>
        <NavLink
          to={`/folio/${id}/ledger${isHistorical ? "?at=" + historicalVersion : ""}`}
          className={activeSection === "ledger" ? "active" : ""}
        >
          Journal &amp; Replay
        </NavLink>
      </nav>

      <div className={`status-banner status-${status}`} role="status">
        <span>
          <strong>[{status.toUpperCase()}]</strong> {actionMsg || statusText}
        </span>
        <div className="d-flex gap-2">
          {isHistorical && (
            <button type="button" onClick={() => selectVersion(null)}>
              Leave Historical v{historicalVersion}
            </button>
          )}
          {retry && !isHistorical && (
            <button onClick={() => send(retry)}>Retry same key</button>
          )}
          <button type="button" onClick={refresh}>
            Refresh
          </button>
        </div>
      </div>

      {s && collectionData ? (
        <FolioContext.Provider
          value={{
            s,
            c: collectionData,
            path,
            id,
            run,
            send,
            role,
            isHistorical,
            selectVersion,
            allowanceOverride,
            compareConstant,
            effectiveFinding,
            constantFinding,
          }}
        >
          {activeSection === "lab" ? (
            <ConservationLab />
          ) : activeSection === "ledger" ? (
            <JournalLedger />
          ) : (
            <ReadingTable />
          )}
        </FolioContext.Provider>
      ) : (
        <p className="mt-3">Reading the Royal Archive…</p>
      )}
    </main>
  );
}

// ---------- Root Router Preserving Intended Destination ----------
function App() {
  const [role, setRole] = useState(sessionStorage.role || "");
  const [expiredMsg, setExpiredMsg] = useState("");
  const location = useLocation();
  const navigate = useNavigate();

  const handleLogout = useCallback(() => {
    localStorage.removeItem("folio");
    sessionStorage.clear();
    store.dispatch(workspaceSlice.actions.clearAll());
    setExpiredMsg("");
    setRole("");
  }, []);

  const handleExpired = useCallback(() => {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("role");
    sessionStorage.intendedPath = location.pathname + location.search;
    setExpiredMsg("Your 45-minute console session expired. Sign in to resume.");
    setRole("");
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!role && location.pathname && location.pathname !== "/") {
      sessionStorage.intendedPath = location.pathname + location.search;
    }
  }, [role, location.pathname, location.search]);

  if (!role) {
    return (
      <Login
        expiredMessage={expiredMsg}
        onSuccess={(newRole) => {
          setExpiredMsg("");
          setRole(newRole);
          const dest = sessionStorage.intendedPath;
          sessionStorage.removeItem("intendedPath");
          if (dest) navigate(dest, { replace: true });
        }}
      />
    );
  }

  return (
    <Routes>
      <Route
        path="/"
        element={
          <DeskShell
            role={role}
            onLogout={handleLogout}
            onExpired={handleExpired}
          />
        }
      />
      <Route
        path="/lab"
        element={
          <DeskShell
            role={role}
            onLogout={handleLogout}
            onExpired={handleExpired}
          />
        }
      />
      <Route
        path="/ledger"
        element={
          <DeskShell
            role={role}
            onLogout={handleLogout}
            onExpired={handleExpired}
          />
        }
      />
      <Route
        path="/folio/:folioId"
        element={
          <DeskShell
            role={role}
            onLogout={handleLogout}
            onExpired={handleExpired}
          />
        }
      />
      <Route
        path="/folio/:folioId/v/:version"
        element={
          <DeskShell
            role={role}
            onLogout={handleLogout}
            onExpired={handleExpired}
          />
        }
      />
      <Route
        path="/folio/:folioId/lab"
        element={
          <DeskShell
            role={role}
            onLogout={handleLogout}
            onExpired={handleExpired}
          />
        }
      />
      <Route
        path="/folio/:folioId/ledger"
        element={
          <DeskShell
            role={role}
            onLogout={handleLogout}
            onExpired={handleExpired}
          />
        }
      />
    </Routes>
  );
}

createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <HashRouter>
      <App />
    </HashRouter>
  </Provider>,
);
