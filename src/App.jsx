import { useEffect, useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import Chart from "chart.js/auto";
import "./App.css";

const COLAB = {
  rows: 3637,
  businessDays: 3770,
  trainSize: 3016,
  testSize: 754,
  trainEnd: "18 Jan 2022",
  testStart: "19 Jan 2022",
  forecastLevel: 389.790009,
  forecastHorizon: 30,
  forecastStart: new Date(2024, 11, 10),
  metrics: { aic: "-11,705.1147", bic: "-11,699.1033", hqic: "-11,702.9530", rmse: "8.82", mae: "6.26", mape: "2.73%" },
  summary: { logLik: "5,853.557", sigma2: "0.0012", jb: "4,680.00", kurtosis: "9.10", skew: "0.01", het: "1.23" },
  stationarity: [
    { series: "Log Close", adf: 0.9791, kpss: 0.01, stationary: false },
    { series: "Diff 1 (d = 1)", adf: 0.0, kpss: 0.1, stationary: true },
  ],
  ljungBox: [
    { lag: 10, stat: 14.510284, p: 0.150962 },
    { lag: 20, stat: 21.407837, p: 0.373487 },
  ],
  aicTable: [
    { p: 0, q: 0, aic: -11705.114687, bic: -11699.103331 },
    { p: 0, q: 3, aic: -11703.580335, bic: -11679.534914 },
    { p: 3, q: 0, aic: -11703.341058, bic: -11679.295638 },
    { p: 1, q: 0, aic: -11703.11629, bic: -11691.093579 },
    { p: 0, q: 1, aic: -11703.09587, bic: -11691.07316 },
  ],
  crossCount: { golden: 13, death: 12 },
};

const money = (v) =>
  Number.isFinite(v)
    ? "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "—";
const number = (v) =>
  Number.isFinite(v) ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—";
const percent = (v) => (Number.isFinite(v) ? `${(v * 100).toFixed(2)}%` : "—");
const dateLabel = (d) =>
  d instanceof Date && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    : "—";
const dayKey = (d) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

function parseDate(value) {
  if (!value) return null;
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) return parsed;
  const match = String(value).match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (match) {
    let year = Number(match[3]);
    if (year < 100) year += 2000;
    return new Date(year, Number(match[1]) - 1, Number(match[2]));
  }
  return null;
}
function toNumber(value) {
  return Number(String(value ?? "").replace(/[$,]/g, "").trim());
}
function rollingMean(values, window) {
  return values.map((_, index) =>
    index + 1 < window
      ? null
      : values.slice(index - window + 1, index + 1).reduce((sum, x) => sum + x, 0) / window
  );
}
function correlation(a, b) {
  const pairs = a.map((x, i) => [x, b[i]]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (pairs.length < 3) return NaN;
  const mx = pairs.reduce((s, p) => s + p[0], 0) / pairs.length;
  const my = pairs.reduce((s, p) => s + p[1], 0) / pairs.length;
  let cov = 0, xx = 0, yy = 0;
  pairs.forEach(([x, y]) => {
    cov += (x - mx) * (y - my);
    xx += (x - mx) ** 2;
    yy += (y - my) ** 2;
  });
  return cov / Math.sqrt(xx * yy);
}

/* Seri hari kerja (setara y.asfreq("B").ffill() di notebook) */
function businessSeries(rows) {
  const byKey = new Map(rows.map((r) => [dayKey(r.Date), r.Close]));
  const first = rows[0].Date;
  const endKey = dayKey(rows[rows.length - 1].Date);
  const cursor = new Date(first.getFullYear(), first.getMonth(), first.getDate());
  const out = [];
  let last = null;
  while (dayKey(cursor) <= endKey) {
    const dow = cursor.getDay();
    if (dow !== 0 && dow !== 6) {
      const v = byKey.get(dayKey(cursor));
      if (v !== undefined) last = v;
      if (last !== null) out.push({ Date: new Date(cursor), Close: last });
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

function ChartCanvas({ chartId, type = "line", labels, datasets, percentAxis = false, compact = false, logScale = false }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    if (!canvasRef.current || !labels?.length) return undefined;
    const chart = new Chart(canvasRef.current, {
      type,
      data: {
        labels,
        datasets: datasets.map((dataset) => ({
          ...dataset,
          borderWidth: dataset.borderWidth ?? 2,
          pointRadius: 0,
          tension: 0.18,
          ...(type === "line" ? {} : { borderRadius: 3 }),
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: {
            display: true,
            labels: { usePointStyle: true, boxWidth: 7, boxHeight: 7, color: "#718096", font: { size: 10 }, padding: 15 },
          },
          tooltip: {
            backgroundColor: "#172b4d",
            padding: 10,
            titleFont: { size: 10 },
            bodyFont: { size: 10 },
            callbacks: percentAxis
              ? { label: (ctx) => `${ctx.dataset.label}: ${(ctx.parsed.y * 100).toFixed(2)}%` }
              : {},
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: "#8994a4", maxTicksLimit: compact ? 6 : 7, font: { size: 9 }, maxRotation: 0 },
          },
          y: {
            type: logScale ? "logarithmic" : "linear",
            grid: { color: "#edf1f5" },
            ticks: {
              color: "#8994a4",
              font: { size: 9 },
              callback: (value) => percentAxis ? `${(value * 100).toFixed(0)}%` : Number(value).toLocaleString("en-US"),
            },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [chartId, type, labels, datasets, percentAxis, compact, logScale]);
  return <div className={`chart-wrap ${compact ? "small" : ""}`}><canvas ref={canvasRef} /></div>;
}

function EmptyChart({ children = "Import file TESLA.csv untuk menampilkan visualisasi." }) {
  return <div className="empty"><div><strong>Data belum tersedia</strong>{children}</div></div>;
}

export default function App() {
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState("Menunggu file CSV");
  const [message, setMessage] = useState("");
  const [range, setRange] = useState("ALL");
  const [logScale, setLogScale] = useState(false);

  const analytics = useMemo(() => {
    if (!rows.length) return null;
    const close = rows.map((r) => r.Close);
    const adjusted = rows.map((r) => r.AdjClose);
    const volume = rows.map((r) => r.Volume);
    const dates = rows.map((r) => r.Date);
    const returns = adjusted.map((v, i) => (i ? v / adjusted[i - 1] - 1 : null));
    const validReturns = returns.filter(Number.isFinite);
    const mean = validReturns.reduce((s, v) => s + v, 0) / Math.max(1, validReturns.length);
    const variance = validReturns.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, validReturns.length - 1);
    const annualVolatility = Math.sqrt(variance) * Math.sqrt(252);
    let peak = -Infinity;
    let maxDrawdown = 0;
    const drawdown = adjusted.map((value) => {
      peak = Math.max(peak, value);
      const current = value / peak - 1;
      maxDrawdown = Math.min(maxDrawdown, current);
      return current;
    });
    const ma50 = rollingMean(close, 50);
    const ma200 = rollingMean(close, 200);

    // Golden cross / death cross — logika sama dengan notebook:
    // sig = (MA50 > MA200).astype(int); cross = sig.diff()  (NaN dihitung sebagai 0)
    const crosses = [];
    let prevSig = 0;
    rows.forEach((r, i) => {
      const sig = ma50[i] !== null && ma200[i] !== null && ma50[i] > ma200[i] ? 1 : 0;
      if (i > 0 && sig !== prevSig) crosses.push({ date: r.Date, type: sig === 1 ? "Golden cross" : "Death cross" });
      prevSig = sig;
    });

    const volumeCorrelation = correlation(volume, returns.map((v) => Number.isFinite(v) ? Math.abs(v) : null));

    // Matriks korelasi (heatmap di notebook)
    const corrVars = [
      ["Open", rows.map((r) => r.Open)],
      ["High", rows.map((r) => r.High)],
      ["Low", rows.map((r) => r.Low)],
      ["Close", close],
      ["Adj Close", adjusted],
      ["Volume", volume],
      ["Return", returns],
    ];
    const corrLabels = corrVars.map((v) => v[0]);
    const corrMatrix = corrVars.map(([, a]) => corrVars.map(([, b]) => correlation(a, b)));

    // Histogram return harian (100 bin, seperti sns.histplot(bins=100))
    const rMin = Math.min(...validReturns);
    const rMax = Math.max(...validReturns);
    const bins = 100;
    const width = (rMax - rMin) / bins || 1;
    const counts = Array(bins).fill(0);
    validReturns.forEach((v) => { counts[Math.min(bins - 1, Math.floor((v - rMin) / width))] += 1; });
    const histLabels = counts.map((_, i) => `${((rMin + width * (i + 0.5)) * 100).toFixed(1)}%`);

    const monthlyMap = {};
    rows.forEach((r) => {
      const key = `${r.Date.getFullYear()}-${String(r.Date.getMonth() + 1).padStart(2, "0")}`;
      monthlyMap[key] = r.AdjClose;
    });
    const monthKeys = Object.keys(monthlyMap).sort();
    const monthlyLabels = monthKeys.slice(1);
    const monthlyReturns = monthKeys.slice(1).map((key, i) => monthlyMap[key] / monthlyMap[monthKeys[i]] - 1);
    const rollingVolatility = returns.map((_, i) => {
      if (i < 30) return null;
      const sample = returns.slice(i - 29, i + 1).filter(Number.isFinite);
      if (sample.length < 2) return null;
      const avg = sample.reduce((s, v) => s + v, 0) / sample.length;
      const sd = Math.sqrt(sample.reduce((s, v) => s + (v - avg) ** 2, 0) / (sample.length - 1));
      return sd * Math.sqrt(252);
    });
    const yearlyMap = {};
    rows.forEach((r) => { yearlyMap[r.Date.getFullYear()] = r.AdjClose; });
    const years = Object.keys(yearlyMap).map(Number).sort((a, b) => a - b);
    const yearlyLabels = years.slice(1).map(String);
    const yearlyReturns = years.slice(1).map((year, i) => yearlyMap[year] / yearlyMap[years[i]] - 1);
    return {
      close, adjusted, volume, dates, returns, mean, annualVolatility, maxDrawdown, drawdown,
      ma50, ma200, crosses, volumeCorrelation, corrLabels, corrMatrix, histLabels, histCounts: counts,
      monthlyLabels, monthlyReturns, rollingVolatility, yearlyLabels, yearlyReturns,
    };
  }, [rows]);

  const visiblePrice = useMemo(() => {
    if (!analytics) return null;
    const lastDate = rows[rows.length - 1].Date;
    const start = new Date(lastDate);
    if (range === "1Y") start.setFullYear(start.getFullYear() - 1);
    if (range === "5Y") start.setFullYear(start.getFullYear() - 5);
    const index = range === "ALL" ? 0 : Math.max(0, rows.findIndex((r) => r.Date >= start));
    return {
      labels: rows.slice(index).map((r) => dateLabel(r.Date)),
      close: analytics.close.slice(index),
      ma50: analytics.ma50.slice(index),
      ma200: analytics.ma200.slice(index),
    };
  }, [analytics, rows, range]);

  // Proyeksi 30 hari kerja ke depan (hasil sel "Prediksi ke depan" di notebook)
  const forecast = useMemo(() => {
    if (!rows.length) return null;
    const history = rows.slice(-260);
    const dates = [];
    const cursor = new Date(COLAB.forecastStart);
    while (dates.length < COLAB.forecastHorizon) {
      if (cursor.getDay() !== 0 && cursor.getDay() !== 6) dates.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    return {
      labels: [...history.map((r) => dateLabel(r.Date)), ...dates.map(dateLabel)],
      actual: [...history.map((r) => r.Close), ...Array(COLAB.forecastHorizon).fill(null)],
      predicted: [...Array(history.length).fill(null), ...Array(COLAB.forecastHorizon).fill(COLAB.forecastLevel)],
    };
  }, [rows]);

  // Split 80:20 pada seri hari kerja + prediksi test set.
  // ARIMA(0,1,0) tanpa konstanta: prediksi satu langkah = nilai sebelumnya (rolling),
  // prediksi multi-step = level terakhir data train (datar).
  const testSet = useMemo(() => {
    if (rows.length < 30) return null;
    const bd = businessSeries(rows);
    const split = Math.floor(bd.length * 0.8);
    const train = bd.slice(0, split);
    const test = bd.slice(split);
    const hist = train.slice(-300);
    const lastTrain = bd[split - 1].Close;
    const nHist = hist.length;
    const nTest = test.length;
    return {
      total: bd.length,
      trainSize: train.length,
      testSize: nTest,
      trainEnd: train[train.length - 1].Date,
      testStart: test[0].Date,
      labels: [...hist, ...test].map((r) => dateLabel(r.Date)),
      train: [...hist.map((r) => r.Close), ...Array(nTest).fill(null)],
      actual: [...Array(nHist).fill(null), ...test.map((r) => r.Close)],
      rolling: [...Array(nHist).fill(null), ...test.map((_, i) => bd[split + i - 1].Close)],
      multi: [...Array(nHist).fill(null), ...Array(nTest).fill(lastTrain)],
    };
  }, [rows]);

  function loadCsv(input, filename = "TESLA.csv") {
    setStatus("Memuat dataset...");
    setMessage("");

    Papa.parse(input, {
      header: true,
      skipEmptyLines: true,
      complete: (result) => {
        try {
          const fields = result.meta.fields || [];
          // Normalisasi nama kolom: huruf kecil, spasi dihapus ("Adj Close" -> "adjclose")
          const find = (name) =>
            fields.find((field) => field.toLowerCase().replace(/\s/g, "") === name);

          const dateKey = find("date");
          const closeKey = find("close");
          const adjustedKey = find("adjclose") || closeKey;
          const openKey = find("open");
          const highKey = find("high");
          const lowKey = find("low");
          const volumeKey = find("volume");

          if (!dateKey || !closeKey || !volumeKey) {
            throw new Error("Kolom wajib tidak ditemukan. Pastikan ada Date, Close, dan Volume.");
          }

          const parsed = result.data
            .map((r) => ({
              Date: parseDate(r[dateKey]),
              Open: toNumber(r[openKey]),
              High: toNumber(r[highKey]),
              Low: toNumber(r[lowKey]),
              Close: toNumber(r[closeKey]),
              AdjClose: toNumber(r[adjustedKey]),
              Volume: toNumber(r[volumeKey]),
            }))
            .filter(
              (r) =>
                r.Date &&
                !Number.isNaN(r.Date.getTime()) &&
                Number.isFinite(r.Close) &&
                Number.isFinite(r.AdjClose) &&
                Number.isFinite(r.Volume)
            )
            .sort((a, b) => a.Date - b.Date);

          if (parsed.length < 30) {
            throw new Error("Data valid terlalu sedikit. Minimal 30 baris diperlukan.");
          }

          setRows(parsed);
          setStatus("CSV berhasil dimuat");
          setMessage(
            `Berhasil memuat ${parsed.length.toLocaleString("en-US")} observasi dari ${filename}.` +
              (parsed.length !== COLAB.rows
                ? ` Catatan: notebook Colab memakai ${COLAB.rows.toLocaleString("en-US")} baris, sehingga hasil model di bawah mungkin tidak identik dengan data ini.`
                : "")
          );
        } catch (error) {
          setRows([]);
          setStatus("Gagal memuat CSV");
          setMessage(error.message);
        }
      },
      error: () => {
        setRows([]);
        setStatus("Gagal memuat CSV");
        setMessage("File CSV tidak dapat dibaca.");
      },
    });
  }

  // Memuat TESLA.csv secara otomatis dari folder public saat dashboard dibuka.
  useEffect(() => {
    fetch("/TESLA.csv")
      .then((response) => {
        if (!response.ok) {
          throw new Error("TESLA.csv tidak ditemukan. Pastikan file berada di folder public.");
        }
        return response.text();
      })
      .then((csvText) => loadCsv(csvText, "TESLA.csv"))
      .catch((error) => {
        setStatus("Dataset belum tersedia");
        setMessage(error.message);
      });
  }, []);

  // Tetap sediakan opsi untuk mengganti dataset melalui tombol Import.
  function handleFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.name !== "TESLA.csv") {
      setStatus("Gagal memuat CSV");
      setMessage("Hanya file bernama TESLA.csv yang dapat diimpor.");
      event.target.value = "";
      return;
    }

    loadCsv(file, file.name);
    event.target.value = "";
  }

  const latest = rows.length ? rows[rows.length - 1] : null;
  const recentRows = rows.slice(-8).reverse();
  const goldenCount = analytics ? analytics.crosses.filter((c) => c.type === "Golden cross").length : null;
  const deathCount = analytics ? analytics.crosses.filter((c) => c.type === "Death cross").length : null;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">T</div>
          <div><div className="brand-name">TESLA ANALYTICS</div><div className="brand-sub">Equity research platform</div></div>
        </div>
        <div>
          <div className="nav-label">Workspace</div>
          <nav className="nav-links">
            <a className="active" href="#overview"><span>▦</span>Overview</a>
            <a href="#market"><span>⌁</span>Market performance</a>
            <a href="#risk"><span>◫</span>Risk analytics</a>
            <a href="#forecast"><span>⌁</span>Forecast & model</a>
            <a href="#data"><span>▤</span>Data overview</a>
          </nav>
        </div>
        <div>
          <div className="nav-label">Instrument</div>
          <div className="sidebar-box"><strong>NASDAQ · TSLA</strong><p>Tesla, Inc.<br />Historical daily market data<br />29 Jun 2010 – 09 Dec 2024</p></div>
        </div>
        <div className="sidebar-box sidebar-note"><strong>Research note</strong><p>Dashboard ini menampilkan analisis historis notebook, bukan data harga real-time atau rekomendasi investasi.</p></div>
      </aside>

      <main className="main-content">
        <header className="topbar" id="overview">
          <div><div className="eyebrow">Equity research / United States</div><h1>Tesla Market Intelligence</h1><p className="subtitle">Historical price performance, risk indicators and ARIMA model evaluation</p></div>
          <div className="top-actions">
            <div className="status"><span className={`status-dot ${rows.length ? "loaded" : ""}`} />{status}</div>
            <label className="upload-button">↑&nbsp; Import TESLA.csv<input type="file" accept=".csv,text/csv" onChange={handleFile} /></label>
          </div>
        </header>

        {message && <div className={`notice ${status.includes("Gagal") ? "error" : ""}`}>{message}</div>}

        <div className="section-heading"><h2>Executive snapshot</h2><span>{latest ? `Dataset: ${dateLabel(rows[0].Date)} — ${dateLabel(latest.Date)}` : "Dataset: 29 Jun 2010 — 09 Dec 2024 · Colab analysis"}</span></div>
        <section className="kpi-grid">
          <KPI label="Latest closing price" value={latest ? money(latest.Close) : "—"} foot={latest ? `As of ${dateLabel(latest.Date)}` : "Import CSV untuk menghitung"} icon="＄" />
          <KPI label="Annualized volatility" value={analytics ? percent(analytics.annualVolatility) : "—"} foot="Std. dev. daily return × √252" icon="⌁" />
          <KPI label="Maximum drawdown" value={analytics ? percent(analytics.maxDrawdown) : "—"} foot="Peak-to-trough decline" icon="↘" />
          <KPI label="Average daily volume" value={analytics ? number(analytics.volume.reduce((s, v) => s + v, 0) / analytics.volume.length) : "—"} foot="Rata-rata volume dataset" icon="▥" />
        </section>

        <div className="section-heading" id="market"><h2>Market performance</h2><span>Price history and trend indicators</span></div>
        <section className="content-grid">
          <Panel
            title="Historical closing price"
            desc={`Daily Close price · USD${logScale ? " · skala log" : ""}`}
            action={
              <div className="range-tabs">
                {["ALL", "5Y", "1Y"].map((v) => <button key={v} className={range === v ? "selected" : ""} onClick={() => setRange(v)}>{v}</button>)}
                <button className={logScale ? "selected" : ""} onClick={() => setLogScale((v) => !v)}>LOG</button>
              </div>
            }
          >
            {visiblePrice ? <ChartCanvas chartId="price" logScale={logScale} labels={visiblePrice.labels} datasets={[
              { label: "Close price", data: visiblePrice.close, borderColor: "#356ae6", borderWidth: 2.2 },
              { label: "MA 50", data: visiblePrice.ma50, borderColor: "#e0a13b", borderWidth: 1.5 },
              { label: "MA 200", data: visiblePrice.ma200, borderColor: "#7b8798", borderWidth: 1.5 },
            ]} /> : <EmptyChart />}
          </Panel>
          <Panel title="Market indicators" desc="Computed from uploaded historical data" action={<span className="pill">Technical view</span>}>
            <Metric label="Moving average · 50 days" value={analytics ? money(analytics.ma50.at(-1)) : "—"} />
            <Metric label="Moving average · 200 days" value={analytics ? money(analytics.ma200.at(-1)) : "—"} />
            <Metric label="Latest daily return" value={analytics ? percent(analytics.returns.at(-1)) : "—"} />
            <Metric label="Average daily return" value={analytics ? percent(analytics.mean) : "—"} />
            <Metric label="Volume / absolute return corr." value={analytics && Number.isFinite(analytics.volumeCorrelation) ? analytics.volumeCorrelation.toFixed(3) : "—"} />
            <Metric label="Golden cross / death cross" value={analytics ? `${goldenCount} / ${deathCount}` : "—"} />
            <Metric label="Trading observations" value={analytics ? rows.length.toLocaleString("en-US") : "—"} />
            <div className="note">Moving average dihitung dari kolom <b>Close</b>. Golden cross terjadi saat MA50 memotong MA200 dari bawah ke atas; death cross sebaliknya.</div>
          </Panel>
        </section>

        <section className="two-column">
          <Panel title="Trading volume" desc="Volume harian · juta lembar saham" action={<span className="pill">Volume</span>}>
            {analytics ? <ChartCanvas chartId="volume" compact labels={analytics.dates.map(dateLabel)} datasets={[{ label: "Volume (juta)", data: analytics.volume.map((v) => v / 1e6), borderColor: "#8994a4", borderWidth: 1, fill: true, backgroundColor: "rgba(137,148,164,.18)" }]} /> : <EmptyChart />}
          </Panel>
          <Panel title="Golden cross & death cross" desc="Perpotongan MA50 dan MA200 pada Close" action={<span className="pill">{analytics ? `${analytics.crosses.length} sinyal` : "Signals"}</span>}>
            {analytics ? (
              <>
                <div className="table-scroll" style={{ maxHeight: 250, overflowY: "auto" }}>
                  <table>
                    <thead><tr><th>Tanggal</th><th>Sinyal</th></tr></thead>
                    <tbody>
                      {analytics.crosses.map((c) => (
                        <tr key={c.date.toISOString()}>
                          <td>{dateLabel(c.date)}</td>
                          <td><b style={{ color: c.type === "Golden cross" ? "#2ca77b" : "#d85b66" }}>{c.type}</b></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="note">Notebook Colab mencatat {COLAB.crossCount.golden} golden cross dan {COLAB.crossCount.death} death cross pada dataset {COLAB.rows.toLocaleString("en-US")} baris.</div>
              </>
            ) : <EmptyChart />}
          </Panel>
        </section>

        <div className="section-heading" id="risk"><h2>Risk & return analytics</h2><span>Return distribution, volatility and drawdown</span></div>
        <section className="two-column">
          <Panel title="Monthly returns" desc="Return bulanan berdasarkan Adj Close" action={<span className="pill">Monthly</span>}>
            {analytics ? <ChartCanvas chartId="monthly" type="bar" compact labels={analytics.monthlyLabels} datasets={[{ label: "Monthly return", data: analytics.monthlyReturns, backgroundColor: analytics.monthlyReturns.map((v) => v >= 0 ? "#2ca77b" : "#df6670") }]} percentAxis /> : <EmptyChart />}
          </Panel>
          <Panel title="Annualized rolling volatility" desc="30-day rolling window · daily returns" action={<span className="pill">30D rolling</span>}>
            {analytics ? <ChartCanvas chartId="rolling-vol" compact labels={analytics.dates.map(dateLabel)} datasets={[{ label: "30D annualized volatility", data: analytics.rollingVolatility, borderColor: "#e0a13b" }]} percentAxis /> : <EmptyChart />}
          </Panel>
          <Panel title="Drawdown profile" desc="Decline from historical running peak" action={<span className="pill">Risk</span>}>
            {analytics ? <ChartCanvas chartId="drawdown" compact labels={analytics.dates.map(dateLabel)} datasets={[{ label: "Drawdown", data: analytics.drawdown, borderColor: "#d85b66", fill: true, backgroundColor: "rgba(216,91,102,.09)" }]} percentAxis /> : <EmptyChart />}
          </Panel>
          <Panel title="Yearly return summary" desc="Annual return from adjusted closing price" action={<span className="pill">Annual</span>}>
            {analytics ? <ChartCanvas chartId="yearly" type="bar" compact labels={analytics.yearlyLabels} datasets={[{ label: "Yearly return", data: analytics.yearlyReturns, backgroundColor: analytics.yearlyReturns.map((v) => v >= 0 ? "#2ca77b" : "#df6670") }]} percentAxis /> : <EmptyChart />}
          </Panel>
          <Panel title="Daily return distribution" desc="Histogram return harian · 100 bin" action={<span className="pill">Distribution</span>}>
            {analytics ? <ChartCanvas chartId="hist" type="bar" compact labels={analytics.histLabels} datasets={[{ label: "Jumlah hari", data: analytics.histCounts, backgroundColor: "#356ae6" }]} /> : <EmptyChart />}
          </Panel>
          <Panel title="Correlation matrix" desc="Open, High, Low, Close, Adj Close, Volume, Return" action={<span className="pill">Heatmap</span>}>
            {analytics ? <CorrHeatmap labels={analytics.corrLabels} matrix={analytics.corrMatrix} /> : <EmptyChart />}
          </Panel>
        </section>

        <div className="section-heading" id="forecast"><h2>Forecast & model diagnostics</h2><span>ARIMA analysis reproduced from Colab outputs</span></div>
        <section className="content-grid">
          <Panel title="Historical forecast projection" desc="30 business-day forecast · model output from Colab" action={<span className="pill">ARIMA</span>}>
            {forecast ? <ChartCanvas chartId="forecast" labels={forecast.labels} datasets={[
              { label: "Historical close", data: forecast.actual, borderColor: "#356ae6", borderWidth: 2 },
              { label: "Colab ARIMA forecast", data: forecast.predicted, borderColor: "#e0a13b", borderDash: [5, 4], borderWidth: 2 },
            ]} /> : <EmptyChart>Import TESLA.csv untuk menampilkan histori dan proyeksi model.</EmptyChart>}
            <div className="note">Proyeksi notebook dimulai 10 Desember 2024 dengan nilai datar sekitar $389.79 hingga 20 Januari 2025 (30 hari kerja). ARIMA(0,1,0) pada log(Close) tanpa konstanta menghasilkan proyeksi level konstan sama dengan harga terakhir. Ini hasil historis notebook, bukan prediksi harga saat ini.</div>
          </Panel>
          <Panel title="ARIMA model performance" desc="Chronological 80:20 train-test split" action={<span className="pill">Colab result</span>}>
            <div className="model-banner"><div><div className="model-name">ARIMA (0, 1, 0)</div><div className="model-caption">Selected by minimum AIC · d = 1 · grid p, q = 0–5</div></div><span className="model-tag">Selected model</span></div>
            <Metric label="Train sample" value={`${COLAB.trainSize.toLocaleString("en-US")} obs · s.d. ${COLAB.trainEnd}`} />
            <Metric label="Test sample" value={`${COLAB.testSize.toLocaleString("en-US")} obs · dari ${COLAB.testStart}`} />
            <Metric label="AIC" value={COLAB.metrics.aic} />
            <Metric label="BIC" value={COLAB.metrics.bic} />
            <Metric label="HQIC" value={COLAB.metrics.hqic} />
            <Metric label="RMSE" value={COLAB.metrics.rmse} />
            <Metric label="MAE" value={COLAB.metrics.mae} />
            <Metric label="MAPE" value={COLAB.metrics.mape} />
            <Metric label="Forecast base level" value={money(COLAB.forecastLevel)} />
            <div className="note">Evaluasi dilakukan secara rolling one-step-ahead: model diperbarui dengan observasi aktual sebelumnya pada setiap langkah test. Metrik ini bukan hasil prediksi multi-step statis sepanjang test set.</div>
          </Panel>
        </section>

        <section className="content-grid">
          <Panel title="Test set: actual vs prediction" desc="300 hari kerja terakhir train + seluruh test set · USD" action={<span className="pill">Backtest</span>}>
            {testSet ? <ChartCanvas chartId="testset" labels={testSet.labels} datasets={[
              { label: "Train", data: testSet.train, borderColor: "#7b8798", borderWidth: 1.5 },
              { label: "Aktual", data: testSet.actual, borderColor: "#356ae6", borderWidth: 2 },
              { label: "ARIMA (rolling)", data: testSet.rolling, borderColor: "#e0a13b", borderDash: [5, 4], borderWidth: 1.5 },
              { label: "ARIMA (multi-step)", data: testSet.multi, borderColor: "#d85b66", borderDash: [2, 3], borderWidth: 1.5 },
            ]} /> : <EmptyChart>Import TESLA.csv untuk menampilkan backtest.</EmptyChart>}
            <div className="note">
              {testSet
                ? `Seri hari kerja (asfreq "B" + ffill): ${testSet.total.toLocaleString("en-US")} titik; train ${testSet.trainSize.toLocaleString("en-US")} s.d. ${dateLabel(testSet.trainEnd)}, test ${testSet.testSize.toLocaleString("en-US")} mulai ${dateLabel(testSet.testStart)}. `
                : ""}
              Karena ARIMA(0,1,0) adalah random walk, prediksi rolling mengikuti harga hari sebelumnya, sedangkan prediksi multi-step datar di level terakhir train.
            </div>
          </Panel>
          <Panel title="Stationarity & residual tests" desc="Pada data train · hasil notebook Colab" action={<span className="pill">Diagnostics</span>}>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Seri</th><th>ADF p</th><th>KPSS p</th><th>Kesimpulan</th></tr></thead>
                <tbody>
                  {COLAB.stationarity.map((s) => (
                    <tr key={s.series}>
                      <td>{s.series}</td>
                      <td>{s.adf.toFixed(4)}</td>
                      <td>{s.kpss.toFixed(4)}</td>
                      <td><b style={{ color: s.stationary ? "#2ca77b" : "#d85b66" }}>{s.stationary ? "Stasioner" : "Tidak stasioner"}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="note">Stasioner jika ADF p &lt; 0.05 dan KPSS p &gt; 0.05. Log Close tidak stasioner, setelah differencing satu kali (d = 1) menjadi stasioner.</div>
            {COLAB.ljungBox.map((l) => (
              <Metric key={l.lag} label={`Ljung-Box lag ${l.lag}`} value={`Q = ${l.stat.toFixed(2)} · p = ${l.p.toFixed(3)}`} />
            ))}
            <Metric label="Jarque-Bera" value={`${COLAB.summary.jb} · kurtosis ${COLAB.summary.kurtosis}`} />
            <Metric label="Heteroskedasticity (H)" value={COLAB.summary.het} />
            <div className="note">Ljung-Box p &gt; 0.05 pada lag 10 dan 20: tidak ada autokorelasi residual yang signifikan. Jarque-Bera signifikan dan kurtosis tinggi menunjukkan residual berekor tebal (tidak normal), umum pada return saham.</div>
          </Panel>
        </section>

        <section className="two-column">
          <Panel title="Order selection" desc="5 kandidat terbaik berdasarkan AIC · d = 1" action={<span className="pill">AIC / BIC</span>}>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Model</th><th>AIC</th><th>BIC</th></tr></thead>
                <tbody>
                  {COLAB.aicTable.map((m, i) => (
                    <tr key={`${m.p}-${m.q}`}>
                      <td>{i === 0 ? <b>ARIMA({m.p},1,{m.q})</b> : `ARIMA(${m.p},1,${m.q})`}</td>
                      <td>{m.aic.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      <td>{m.bic.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Model summary" desc="ARIMA(0,1,0) pada log(Close) · data train" action={<span className="pill">statsmodels</span>}>
            <Metric label="Observations" value={COLAB.trainSize.toLocaleString("en-US")} />
            <Metric label="Log likelihood" value={COLAB.summary.logLik} />
            <Metric label="σ² (sigma2)" value={COLAB.summary.sigma2} />
            <Metric label="Skew" value={COLAB.summary.skew} />
            <div className="note">Tidak ada koefisien AR/MA; satu-satunya parameter adalah varians galat σ². Model ini setara random walk tanpa drift pada log harga.</div>
          </Panel>
        </section>

        <div className="section-heading" id="data"><h2>Data overview</h2><span>Latest observations from imported file</span></div>
        <Panel title="Recent market observations" desc="Open, High, Low, Close, Adjusted Close and Volume" action={<span className="pill">{rows.length.toLocaleString("en-US")} rows</span>}>
          <div className="table-scroll"><table><thead><tr><th>Date</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Adj. Close</th><th>Volume</th></tr></thead>
            <tbody>{recentRows.length ? recentRows.map((r) => <tr key={r.Date.toISOString()}><td>{dateLabel(r.Date)}</td><td>{money(r.Open)}</td><td>{money(r.High)}</td><td>{money(r.Low)}</td><td><b>{money(r.Close)}</b></td><td>{money(r.AdjClose)}</td><td>{number(r.Volume)}</td></tr>) : <tr><td colSpan="7" className="table-empty">Import file TESLA.csv untuk melihat data.</td></tr>}</tbody>
          </table></div>
        </Panel>
        <footer className="footer">TESLA EQUITY ANALYTICS · Historical research dashboard · Source: TESLA.csv & Google Colab notebook</footer>
      </main>
    </div>
  );
}

function KPI({ label, value, foot, icon }) {
  return <div className="card kpi-card"><div className="kpi-top">{label}<span className="kpi-icon">{icon}</span></div><div className="kpi-value">{value}</div><div className="kpi-foot">{foot}</div></div>;
}
function Panel({ title, desc, action, children }) {
  return <section className="card panel"><div className="panel-head"><div><h3>{title}</h3><p>{desc}</p></div>{action}</div>{children}</section>;
}
function Metric({ label, value }) {
  return <div className="metric-row"><span>{label}</span><strong>{value}</strong></div>;
}
function CorrHeatmap({ labels, matrix }) {
  const flat = matrix.flat().filter(Number.isFinite);
  const min = Math.min(...flat);
  const cellStyle = (v) => {
    const t = Number.isFinite(v) ? (v - min) / (1 - min || 1) : 0;
    return { background: `rgba(200, 50, 60, ${(t * 0.85).toFixed(2)})`, color: t > 0.55 ? "#fff" : "#172b4d", textAlign: "center" };
  };
  return (
    <div className="table-scroll">
      <table>
        <thead><tr><th />{labels.map((l) => <th key={l}>{l}</th>)}</tr></thead>
        <tbody>
          {matrix.map((row, i) => (
            <tr key={labels[i]}>
              <td><b>{labels[i]}</b></td>
              {row.map((v, j) => <td key={labels[j]} style={cellStyle(v)}>{Number.isFinite(v) ? v.toFixed(2) : "—"}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
