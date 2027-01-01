import React, {
  useState,
  useEffect,
  useMemo,
  createContext,
  useContext,
} from "react";
import { createRoot } from "react-dom/client";
import {
  HashRouter,
  useLocation,
  useNavigate,
  Routes,
  Route,
  NavLink,
} from "react-router-dom";
import { Provider, useSelector, useDispatch } from "react-redux";
import { configureStore, createSlice } from "@reduxjs/toolkit";
import "bootstrap/dist/css/bootstrap.min.css";
import "./style.css";
const api = async (path, body) => {
  const r = await fetch("/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + sessionStorage.token,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401 && path !== "login") {
    sessionStorage.clear();
    sessionStorage.expired = "1";
    location.reload();
    throw Error("Session expired");
  }
  const raw = await r.text();
  const data = raw ? JSON.parse(raw) : null;
  if (!r.ok) throw Error(data?.message || r.statusText);
  return data;
};
const selection = createSlice({
  name: "selection",
  initialState: [],
  reducers: {
    toggle: (list, { payload: s }) =>
      list.includes(s) ? list.filter((i) => i !== s) : [...list, s],
    set: (_, a) => a.payload,
  },
});
const store = configureStore({ reducer: selection.reducer });
const Folio = createContext(null);
const pct = (n) => (100 * n).toFixed(1) + "%";
function useFolio(id, at) {
  const [folio, set] = useState(null),
    [error, fail] = useState("");
  const refresh = () =>
    api(
      "api/folio/" +
        encodeURIComponent(id) +
        (at !== null ? "?at=" + encodeURIComponent(at) : ""),
    )
      .then((s) => {
        set((old) => (old && old.version > s.version ? old : s));
        fail("");
      })
      .catch((e) => fail("Disconnected or unavailable · " + e.message));
  useEffect(() => {
    set(null);
    refresh();
    if (at !== null) return;
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [id, at]);
  return { folio, error, refresh, set };
}
function Login({ enter }) {
  const [name, user] = useState("curator"),
    [password, pass] = useState(""),
    [error, msg] = useState("");
  async function login(e) {
    e.preventDefault();
    try {
      const info = await api("login", { name, password });
      sessionStorage.removeItem("expired");
      sessionStorage.token = info.token;
      sessionStorage.role = info.role;
      enter(info.role);
    } catch (x) {
      msg(x.message);
    }
  }
  return (
    <main className="container auth">
      <small>ROYAL ARCHIVE / THE TWO DEPOSITIONS</small>
      <h1>Palimpsest</h1>
      {sessionStorage.expired && (
        <p role="alert">Session expired. Please sign in again.</p>
      )}
      <p>One word survives. Which account did it belong to?</p>
      <form onSubmit={login}>
        <label>
          Console
          <select value={name} onChange={(e) => user(e.target.value)}>
            {["curator", "examiner", "historian"].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Password
          <input
            required
            type="password"
            value={password}
            onChange={(e) => pass(e.target.value)}
          />
        </label>
        <button>Sign in</button>
        <p role="alert">{error}</p>
      </form>
    </main>
  );
}
const fact = (r) =>
  r.kind === "upper"
    ? r.a + " in Dawn"
    : r.kind === "turned"
      ? r.a + " turned"
      : r.a + (r.kind === "same" ? " with " : " precedes ") + r.b;
function Finding({ f }) {
  return (
    <>
      <section className="metrics">
        <div>
          <small>Sentence pairs</small>
          <strong>{f.transcriptions}</strong>
        </div>
        <div>
          <small>Opposing pairs</small>
          <strong>{f.pairs}</strong>
        </div>
        <div>
          <small>Archive finding</small>
          <strong>{f.verdict}</strong>
        </div>
        <div>
          <small>Reconstructions</small>
          <strong>{f.total}</strong>
        </div>
        <div>
          <small>Denied / affirmed</small>
          <strong>
            {f.negative} / {f.positive}
          </strong>
        </div>
        <div>
          <small>Weight for denial</small>
          <strong>{f.confidence == null ? "—" : pct(f.confidence)}</strong>
        </div>
      </section>
      <p className="labeltext">{f.label}</p>
      {f.core && (
        <details>
          <summary>
            Minimum evidence · {f.core.join(", ") || "Opening rules alone"}
          </summary>
          {f.verdict === "Conflict" && (
            <p>
              Smallest withdrawal to restore consistency ·{" "}
              {f.repair?.join(", ") || "Impossible"}
            </p>
          )}
          <table>
            <thead>
              <tr>
                <th>Retained</th>
                <th>Denied</th>
                <th>Affirmed</th>
              </tr>
            </thead>
            <tbody>
              {f.checks.map((x) => (
                <tr key={x.ids.join()}>
                  <td>{x.ids.join(", ") || "None"}</td>
                  <td>{x.negative}</td>
                  <td>{x.positive}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {f.differences.length > 0 && (
        <details>
          <summary>
            Strongest denial versus affirmation · log score differences
          </summary>
          {f.differences.map((x) => (
            <p key={x.position}>
              {x.denial} vs {x.affirmation} · {x.delta.toFixed(5)}
            </p>
          ))}
          <p>
            Adjacent seams share instrument readings. Correlated evidence can
            exaggerate relative weight.
          </p>
        </details>
      )}
    </>
  );
}
function Witness({ code }) {
  const { s, path, run } = useContext(Folio);
  const pinned = useSelector((v) => v[0]);
  const [item, show] = useState(null);
  useEffect(() => {
    if (!code) {
      show(null);
      return;
    }
    let active = true;
    show(null);
    run(async () => {
      const data = await api(path + "/check?at=" + s.version, { key: code });
      if (active) show(data);
    });
    return () => {
      active = false;
    };
  }, [code, s.version]);
  if (!item) return null;
  return (
    <div className="paper">
      {item.lines.map((text, i) => (
        <div key={i}>
          <small>
            {i ? "Dusk" : "Dawn"} ·{" "}
            {item.names[i].map((k, j) =>
              pinned && pinned.split("/")[i].split(".")[j] !== k ? (
                <mark key={k}>Δ {k} </mark>
              ) : (
                k + " "
              ),
            )}
          </small>
          <h3>{text}</h3>
        </div>
      ))}
      <details>
        <summary>Seam record / {item.score.toFixed(4)}</summary>
        <p>Disagrees with {item.rejected.join(", ") || "no boxes"}</p>
        {Object.entries(item.boxes).map(([box, cards]) => (
          <p key={box}>
            {box} ·{" "}
            {cards
              .map((r) => fact(r) + " = " + (r.yes ? "yes" : "no"))
              .join(", ")}
          </p>
        ))}
        <table>
          <thead>
            <tr>
              <th>Seam</th>
              <th>Ink</th>
              <th>Fibres</th>
              <th>Gap</th>
              <th>Fit</th>
            </tr>
          </thead>
          <tbody>
            {item.seams.map((e) => (
              <tr key={e.from}>
                <td>
                  {e.from} → {e.to}
                </td>
                <td>{e.ink}</td>
                <td>{e.fibres}</td>
                <td>{e.gap}</td>
                <td>{pct(e.p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
function Workbench({ initial, onAccept }) {
  const { s, c, path, run } = useContext(Folio),
    [order, set] = useState(initial),
    [selected, pick] = useState(0),
    [result, tell] = useState("");
  const parts = order.split(/[./]/),
    tile = (k) => c.fragments.find((f) => f.id === k.slice(0, -1)),
    current = tile(parts[selected] || "");
  function change(a) {
    const key = [a.slice(0, c.length), a.slice(c.length)]
      .map((row) => row.join("."))
      .join("/");
    set(key);
    tell("");
  }
  function validate() {
    if (
      parts.length !== 2 * c.length ||
      order.split("/").length !== 2 ||
      order.split("/")[0].split(".").length !== c.length
    )
      return "Use two complete rows with a slash between them.";
    const seen = new Set();
    for (let i = 0; i < parts.length; i++) {
      const k = parts[i],
        t = tile(k),
        col = i % c.length;
      if (!t || !/[+-]$/.test(k))
        return "Unknown strip or orientation at position " + i;
      if (seen.has(t.id)) return t.id + " appears twice.";
      seen.add(t.id);
      if (!t.slots.includes(col) || (!col && t.id !== (i ? "B" : "A")))
        return t.id + " cannot occupy column " + col;
      if (k.endsWith("-") && !t.turn) return t.id + " cannot turn.";
      const marks = (k) =>
        k.endsWith("-") ? [...tile(k).marks].reverse() : tile(k).marks;
      const [l, r] = marks(k);
      if (
        (!col ? l !== "^" : "^$".includes(l)) ||
        (col === c.length - 1 ? r !== "$" : "^$".includes(r))
      )
        return "Invalid margin at " + k;
      if (col) {
        const prev = marks(parts[i - 1])[1];
        if (prev !== l && prev !== "?" && l !== "?")
          return "Mismatched seam " + parts[i - 1] + " → " + k;
      }
    }
  }
  return (
    <section className="work">
      <h3>Arrange the strips</h3>
      <p>Select a word, then choose its destination or turn the strip.</p>
      {["Dawn", "Dusk"].map((name, y) => (
        <div key={name}>
          <small>{name}</small>
          <div className="strips">
            {parts.slice(y * c.length, (y + 1) * c.length).map((k, j) => (
              <button
                key={j}
                aria-pressed={selected === j + y * c.length}
                onClick={() => pick(j + y * c.length)}
              >
                {k}
                <br />
                {tile(k)?.words}
              </button>
            ))}
          </div>
        </div>
      ))}
      {current && (
        <>
          <p>
            {current.id} · edges {current.marks} · columns{" "}
            {current.slots.join(", ")} · ink {current.ink}, fibres{" "}
            {current.fibres}, level {current.level}
          </p>
          <p>
            {[...c.cards, ...c.tests]
              .filter((r) => [r.a, r.b].includes(current.id))
              .map(
                (r) =>
                  (r.box || r.id) +
                  " " +
                  fact(r) +
                  " " +
                  (r.box
                    ? r.yes
                      ? "yes"
                      : "no"
                    : s.readings.find((x) => x.test === r.id)?.answer ||
                      "untested"),
              )
              .join(" · ")}
          </p>
          <label>
            Exchange with
            <select
              value=""
              onChange={(e) => {
                const j = Number(e.target.value),
                  a = [...parts];
                [a[selected], a[j]] = [a[j], a[selected]];
                change(a);
                pick(j);
              }}
            >
              <option value="" disabled>
                Choose strip
              </option>
              {parts.map((k, j) => (
                <option key={j} value={j}>
                  {k} · {j < c.length ? "Dawn" : "Dusk"} {j % c.length}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={!current.turn}
            onClick={() => {
              const a = [...parts];
              a[selected] =
                current.id + (a[selected].endsWith("-") ? "+" : "-");
              change(a);
            }}
          >
            Reverse {current.id}
          </button>
        </>
      )}
      <button
        onClick={() => {
          set(initial);
          pick(0);
          tell("");
        }}
      >
        Reset
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const error = validate();
          if (error) return tell(error);
          run(async () => {
            const match = await api(path + "/check?at=" + s.version, {
              key: order,
            });
            tell(
              match?.key
                ? "Admitted"
                : "Rejected by catalogue boxes or active inspection readings.",
            );
            if (match?.key) onAccept(order);
          });
        }}
      >
        <label>
          Manual order
          <input
            name="order"
            value={order}
            onChange={(e) => set(e.target.value)}
            required
          />
        </label>
        <button>Check order</button>
        <span role="status">{result}</span>
      </form>
    </section>
  );
}
function Research() {
  const { s, path, c, run } = useContext(Folio),
    [f, set] = useState(null),
    [n, num] = useState(c.allowance),
    [constant, toggle] = useState(false);
  return (
    <details>
      <summary>Temporary study · catalogue allowance and ranking</summary>
      <label>
        Disputed boxes
        <input
          type="number"
          min="0"
          max="12"
          value={n}
          onChange={(e) => num(e.target.value)}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={constant}
          onChange={(e) => toggle(e.target.checked)}
        />{" "}
        Constant ranking
      </label>
      <button
        onClick={() =>
          run(async () =>
            set(
              await api(
                path +
                  "/analysis?at=" +
                  s.version +
                  "&allowance=" +
                  n +
                  (constant ? "&ranking=constant" : ""),
              ),
            ),
          )
        }
      >
        Compare
      </button>
      {f && (
        <>
          <Finding f={f} />
          {f.candidates.slice(0, 5).map((x) => (
            <p key={x.key}>
              {x.key} · {x.score.toFixed(4)}
            </p>
          ))}
        </>
      )}
    </details>
  );
}
function Table() {
  const { c, s, run, path } = useContext(Folio);
  const f = s.finding,
    pinned = useSelector((v) => v),
    dispatch = useDispatch();
  const [draft, edit] = useState("");
  useEffect(() => {
    dispatch(selection.actions.set([]));
  }, [s.version]);
  const choices = useMemo(
    () =>
      Array.from(
        new Set(
          [...f.candidates.map((t) => t.key), f.contrast].filter(Boolean),
        ),
      ),
    [f],
  );
  return (
    <>
      <Finding f={f} />
      <Research />
      <div className="row g-4">
        <section className="col-lg-7">
          <h2>Reading table</h2>
          {choices.length > 0 && (
            <>
              <label>
                Candidate
                <select value={draft} onChange={(e) => edit(e.target.value)}>
                  <option value="">Choose a reconstruction</option>
                  {choices.map((v) => (
                    <option key={v} value={v}>
                      {v} ·{" "}
                      {f.candidates
                        .find((x) => x.key === v)
                        ?.score.toFixed(4) || "contrast"}
                    </option>
                  ))}
                </select>
              </label>
              <Witness code={draft || choices[0]} />
              <button
                onClick={() =>
                  dispatch(selection.actions.set([draft || choices[0]]))
                }
              >
                Pin reading
              </button>
              {f.contrast && (
                <button onClick={() => edit(f.contrast)}>
                  Opposing reading
                </button>
              )}
              {pinned[0] && (
                <>
                  <h3>Pinned comparison</h3>
                  <Witness code={pinned[0]} />
                </>
              )}
            </>
          )}
          <Workbench
            key={draft || choices[0]}
            initial={
              draft ||
              choices[0] ||
              c.fragments.map((t) => t.id + "+").join(".")
            }
            onAccept={edit}
          />
        </section>
        <aside className="col-lg-5">
          <h2>Fragment tray</h2>
          <div className="tray">
            {c.fragments.map((t) => (
              <div key={t.id}>
                <small>
                  {t.id} / {t.marks} · col {t.slots.join(",")}{" "}
                  {t.turn ? "↻" : ""}
                </small>
                <span>{t.words}</span>
              </div>
            ))}
          </div>
          <h3>Archive cards</h3>
          {c.cards.map((r, i) => (
            <p key={i}>
              <b>{r.box}</b> · {fact(r)} / {r.yes ? "yes" : "no"}
            </p>
          ))}
        </aside>
      </div>
    </>
  );
}
function Policy({ t, level = 0 }) {
  return (
    <details>
      <summary>
        {t.id} · worst {t.worst} · mean {t.mean.toFixed(4)} · cost{" "}
        {t.cost.toFixed(4)}
      </summary>
      {t.branches.map((b) => (
        <div className="branch" key={b.answer}>
          {b.answer} ({pct(b.probability)}) · {b.size} arrangements · {b.budget}{" "}
          credits · blank {b.blankLeft ? "available" : "spent"}
          {level < 2 ? (
            <Policy t={b.next} level={level + 1} />
          ) : (
            <p>Next {b.next.id}</p>
          )}
        </div>
      ))}
    </details>
  );
}
function Lab() {
  const { s, c, path, role, send, run } = useContext(Folio);
  const [rev, setRev] = useState(
    s.readings.find((r) => r.answer !== "blank")?.test || "",
  );
  const [guide, save] = useState(null);
  useEffect(() => {
    if (s.phase === "Study")
      run(async () => save(await api(path + "/plan?at=" + s.version)));
    else save(null);
  }, [s.version]);
  return (
    <>
      <Finding f={s.finding} />
      <div className="row g-4">
        <section className="col-lg-7">
          <h2>Conservation desk</h2>
          {role === "curator" && s.phase === "Sealed" && (
            <button onClick={() => send({ action: "open" })}>
              Open collection
            </button>
          )}
          {role === "curator" && s.phase === "Study" && (
            <button onClick={() => send({ action: "submit" })}>
              Submit for review
            </button>
          )}
          {role === "historian" && s.phase === "Review" && (
            <button onClick={() => send({ action: "publish" })}>
              Publish finding
            </button>
          )}
          {s.pending && (
            <div className="paper">
              <h3>Pending · {s.pending}</h3>
              {role === "examiner" &&
                ["yes", "no", "blank"]
                  .filter(
                    (a) =>
                      a !== "blank" ||
                      !s.readings.some((r) => r.answer === "blank"),
                  )
                  .map((answer) => (
                    <button
                      key={answer}
                      onClick={() =>
                        send({ action: "record", test: s.pending, answer })
                      }
                    >
                      Record {answer}
                    </button>
                  ))}
            </div>
          )}
          <table>
            <thead>
              <tr>
                <th>Test</th>
                <th>Question</th>
                <th>Sites</th>
                <th>Cost</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {c.tests.map((t) => (
                <tr key={t.id}>
                  <td>{t.id}</td>
                  <td>{fact(t)}</td>
                  <td>{t.patches.join(", ")}</td>
                  <td>{t.cost}</td>
                  <td>
                    {s.readings.find((r) => r.test === t.id)?.answer || "—"}
                    {s.phase === "Study" &&
                      role === "curator" &&
                      s.available.includes(t.id) && (
                        <button
                          onClick={() =>
                            send({ action: "authorise", test: t.id })
                          }
                        >
                          Use {t.id}
                        </button>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {role === "examiner" &&
            s.phase === "Study" &&
            s.readings.some((r) => r.answer !== "blank") && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const d = new FormData(e.target);
                  send({
                    action: "revise",
                    ...Object.fromEntries(d.entries()),
                  });
                }}
              >
                <h3>Transcript revision</h3>
                <select
                  aria-label="Reading"
                  name="test"
                  value={rev}
                  onChange={(e) => setRev(e.target.value)}
                >
                  {s.readings
                    .filter((r) => r.answer !== "blank")
                    .map((r) => (
                      <option key={r.test}>{r.test}</option>
                    ))}
                </select>
                <select aria-label="Answer" name="answer">
                  <option>
                    {s.readings.find((r) => r.test === rev)?.answer === "yes"
                      ? "no"
                      : "yes"}
                  </option>
                </select>
                <input
                  aria-label="Reason"
                  name="reason"
                  required
                  placeholder="Reason"
                />
                <button>Revise</button>
              </form>
            )}
        </section>
        <aside className="col-lg-5">
          <h2>Inspection study</h2>
          <p>Free patches · {s.freePatches.join(", ") || "none"}</p>
          {guide && (
            <>
              <h3>Recommended · {guide.preferred}</h3>
              <p>
                {guide.states} states · cheapest rule{" "}
                {guide.cheapest || "suspended"}
              </p>
              {guide.choices.map((t) => (
                <Policy t={t} key={t.id} />
              ))}
            </>
          )}
        </aside>
      </div>
    </>
  );
}
function Archive() {
  const { s, id, path, run, c } = useContext(Folio);
  const [events, list] = useState([]),
    [preview, show] = useState(null);
  useEffect(() => {
    run(async () => list(await api(path + "/events")));
  }, [s.version]);
  const v = s;
  const navigate = useNavigate();
  return (
    <>
      <h2>Ledger · version {v.version}</h2>
      <button
        onClick={() => {
          navigate("/ledger?folio=" + id);
        }}
      >
        Return to live
      </button>
      <a
        download={id + ".json"}
        href={
          "data:application/json;charset=utf-8," +
          encodeURIComponent(
            JSON.stringify(
              {
                collection: c,
                events: events.slice(0, v.version),
                publication: v,
              },
              null,
              2,
            ),
          )
        }
      >
        Export journal
      </a>
      <button onClick={() => window.print()}>Print finding</button>
      <Finding f={v.finding} />
      <p>
        Evidence at v{v.version} ·{" "}
        {v.readings
          .map((x) => x.test + " " + x.answer + " (r" + x.revision + ")")
          .join(", ") || "No readings"}
      </p>
      <button onClick={() => navigate("/ledger?folio=" + id + "&at=0")}>
        v0 · opening
      </button>
      <div className="row g-4">
        <section className="col-md-6">
          <h3>Commands</h3>
          {events.map((e) => (
            <div key={e.seq}>
              <button
                onClick={() =>
                  navigate("/ledger?folio=" + id + "&at=" + e.version)
                }
              >
                v{e.version}
              </button>{" "}
              {e.actor} / {e.command.action} {e.command.test} {e.command.answer}{" "}
              {e.command.reason}{" "}
              {e.command.test &&
                events.find(
                  (x) =>
                    x.version > e.version &&
                    x.command.test === e.command.test &&
                    x.command.action === "revise",
                ) &&
                e.command.answer && (
                  <b>
                    {" "}
                    · superseded at v
                    {
                      events.find(
                        (x) =>
                          x.version > e.version &&
                          x.command.test === e.command.test &&
                          x.command.action === "revise",
                      ).version
                    }
                  </b>
                )}
              <small className="d-block">
                {e.at} · {e.request}
              </small>
            </div>
          ))}
        </section>
        <section className="col-md-6">
          <h3>Reading history</h3>
          {v.readings.map((r) => (
            <p key={r.test}>
              {r.test} · {r.answer} · rev {r.revision}
              <button
                onClick={() =>
                  run(async () =>
                    show(
                      await api(
                        path + "/analysis?at=" + v.version + "&omit=" + r.test,
                      ),
                    ),
                  )
                }
              >
                Preview without {r.test}
              </button>
            </p>
          ))}
          {preview && (
            <>
              <h3>Temporary comparison</h3>
              <Finding f={preview} />
            </>
          )}
        </section>
      </div>
    </>
  );
}
function Desk({ role, logout, id, at }) {
  const navigate = useNavigate(),
    url = "?folio=" + id + (at === null ? "" : "&at=" + at);
  const [retry, hold] = useState(null),
    [busy, wait] = useState(false),
    [c, save] = useState(null),
    [msg, note] = useState("");
  const { folio: s, set, error, refresh } = useFolio(id, at);
  const path = "api/folio/" + encodeURIComponent(id);
  const run = async (fn) => {
    try {
      note("");
      await fn();
    } catch (e) {
      note(e.message);
    }
  };
  useEffect(() => {
    run(async () => save(await api("api/collection")));
  }, []);
  async function deliver(cmd) {
    if (busy || at !== null) return;
    wait(true);
    note("Pending…");
    try {
      const result = await api(path, cmd);
      set((old) => (old && old.version > result.version ? old : result));
      hold(null);
      note("Accepted · v" + result.version);
      refresh();
    } catch (e) {
      hold(cmd);
      note("Rejected or disconnected · " + e.message);
      refresh();
    } finally {
      wait(false);
    }
  }
  const send = (body) =>
    deliver({ ...body, version: s.version, key: crypto.randomUUID() });
  return (
    <main className="container py-4">
      <header>
        <b>PALIMPSEST / {role}</b>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigate("/?folio=" + e.target.folio.value);
            store.dispatch(selection.actions.set([]));
          }}
        >
          <input
            name="folio"
            aria-label="Folio"
            defaultValue={id}
            pattern={"[a-z0-9\\-]{1,40}"}
            required
          />
          <button>Load</button>
        </form>
        <button onClick={logout}>Sign out</button>
      </header>
      <nav>
        <NavLink to={"/" + url}>Reconstructions</NavLink>
        <NavLink to={"/lab" + url}>Inspections</NavLink>
        <NavLink to={"/ledger" + url}>Ledger</NavLink>
      </nav>
      {(msg || error) && (
        <p role="alert">
          {error || msg}
          {retry && (
            <button onClick={() => deliver(retry)}>Retry same key</button>
          )}
          <button onClick={refresh}>Refresh</button>
        </p>
      )}
      {s && c ? (
        <Folio.Provider
          value={{
            s,
            c,
            path,
            id,
            run,
            send,
            role: at === null && !busy ? role : "reader",
          }}
        >
          <p>
            {c.name} / {id} / {s.phase} / v{s.version} · {s.budget} credits left
          </p>
          <small>
            {s.model} · revision {s.revision.slice(0, 12)}
          </small>{" "}
          {at !== null && (
            <button onClick={() => navigate("?folio=" + id)}>
              Historical · return to live
            </button>
          )}
          <Routes key={id + s.version}>
            <Route path="/" element={<Table />} />
            <Route path="/lab" element={<Lab />} />
            <Route path="/ledger" element={<Archive />} />
          </Routes>
        </Folio.Provider>
      ) : (
        <p>Reading the archive…</p>
      )}
    </main>
  );
}
function App() {
  const params = new URLSearchParams(useLocation().search),
    target = params.get("folio") || "citadel",
    id = /^[a-z0-9-]{1,40}$/.test(target) ? target : "citadel",
    at = params.get("at");
  useEffect(() => {
    store.dispatch(selection.actions.set([]));
  }, [id, at]);
  const [role, enter] = useState(sessionStorage.role);
  return role ? (
    <Desk
      key={id + ":" + at}
      id={id}
      at={at}
      role={role}
      logout={() => {
        sessionStorage.clear();
        store.dispatch(selection.actions.set([]));
        enter("");
      }}
    />
  ) : (
    <Login enter={enter} />
  );
}
createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <HashRouter>
      <App />
    </HashRouter>
  </Provider>,
);
