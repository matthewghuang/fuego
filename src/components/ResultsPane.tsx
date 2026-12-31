import type {
  ParamDefinition,
  ParamValue,
  ParamValues,
  ScriptErrorInfo,
  SimulationResult,
} from '../engine/types';
import { formatDuration } from '../lib/format';
import { AlertIcon, DownloadIcon, PlayIcon } from './Icons';
import { CashFlowChart } from './CashFlowChart';
import { KpiCards } from './KpiCards';
import { MonteCarloChart } from './MonteCarloChart';
import { NetWorthChart } from './NetWorthChart';
import { ParamControls } from './ParamControls';
import { TimelineLog } from './TimelineLog';

interface ResultsPaneProps {
  result: SimulationResult | null;
  currency: string;
  stale: boolean;
  error: ScriptErrorInfo | null;
  running: boolean;
  elapsedMs: number;
  lastRunInfo: { runs: number; elapsedMs: number; ranAt: string } | null;
  paramValues: ParamValues;
  paramDefinitions: ParamDefinition[];
  onParamChange: (id: string, value: ParamValue) => void;
  onParamReset: () => void;
  onExportCsv: () => void;
  onRun: () => void;
}

function formatLocation(error: ScriptErrorInfo): string | null {
  if (error.line === undefined) return null;
  return error.column !== undefined
    ? `line ${error.line}, column ${error.column}`
    : `line ${error.line}`;
}

export function ResultsPane({
  result,
  currency,
  stale,
  error,
  running,
  elapsedMs,
  lastRunInfo,
  paramValues,
  paramDefinitions,
  onParamChange,
  onParamReset,
  onExportCsv,
  onRun,
}: ResultsPaneProps) {
  const location = error ? formatLocation(error) : null;

  return (
    <div className="results-inner">
      <header className="results-toolbar">
        <div className="results-title-group">
          <h1 className="results-title">Projection</h1>
          {result && lastRunInfo ? (
            <span className="run-meta">
              {lastRunInfo.runs === 1
                ? 'Single deterministic run'
                : `${lastRunInfo.runs} Monte Carlo runs`}{' '}
              · {formatDuration(lastRunInfo.elapsedMs)}
              {result.steps.length > 0 ? ` · ${result.steps.length} steps` : ''}
            </span>
          ) : null}
          {running ? (
            <span className="running-pill" role="status">
              <span className="pulse-dot" aria-hidden="true" />
              Running · {formatDuration(elapsedMs)}
            </span>
          ) : null}
          {stale && !running ? (
            <button type="button" className="stale-pill" onClick={onRun} title="Run with the current script and settings">
              Inputs changed · run to refresh
            </button>
          ) : null}
        </div>
        <button
          type="button"
          className="ghost-button"
          onClick={onExportCsv}
          disabled={!result || result.steps.length === 0}
          title="Export primary time series as CSV"
        >
          <DownloadIcon size={14} />
          Export CSV
        </button>
      </header>

      {error ? (
        <div className="error-banner" role="alert">
          <span className="error-icon">
            <AlertIcon size={18} />
          </span>
          <div className="error-body">
            <div className="error-heading">
              <strong>{error.name || 'Script error'}</strong>
              {error.hook ? <span className="error-chip">{error.hook}</span> : null}
              {location ? <span className="error-chip">{location}</span> : null}
              {error.stepIndex !== undefined && error.hook !== 'top-level' ? (
                <span className="error-chip">step {error.stepIndex}</span>
              ) : null}
            </div>
            <p className="error-message">{error.message}</p>
            {error.stack ? (
              <details className="error-details">
                <summary>Stack trace</summary>
                <pre>{error.stack}</pre>
              </details>
            ) : null}
          </div>
        </div>
      ) : null}

      {result && paramDefinitions.length > 0 ? (
        <ParamControls
          definitions={paramDefinitions}
          values={paramValues}
          onChange={onParamChange}
          onReset={onParamReset}
        />
      ) : null}

      {!result && !error ? (
        <div className="empty-state">
          <span className="empty-icon">
            <PlayIcon size={22} />
          </span>
          <h2>Run a scenario to see your projection</h2>
          <p>
            Your script executes inside a sandboxed Web Worker. Configure controls, cash flows, and
            hooks in the editor, then press Run.
          </p>
        </div>
      ) : null}

      {!result && error ? (
        <div className="empty-state empty-error">
          <span className="empty-icon">
            <AlertIcon size={22} />
          </span>
          <h2>The scenario did not produce results</h2>
          <p>Fix the reported error in the editor, then run again.</p>
        </div>
      ) : null}

      {result ? (
        <div className={stale ? 'results-content results-stale' : 'results-content'}>
          <KpiCards result={result} currency={currency} />
          <NetWorthChart steps={result.steps} currency={currency} />
          <CashFlowChart steps={result.steps} currency={currency} />
          {result.monteCarlo ? (
            <MonteCarloChart monteCarlo={result.monteCarlo} currency={currency} />
          ) : (
            <section className="mc-hint" aria-label="Monte Carlo hint">
              <div>
                <h2 className="chart-title">Monte Carlo stress test</h2>
                <p className="chart-subtitle">
                  Select 100 or 1,000 runs and press Run to see p10–p90 liquid net worth bands and a
                  success rate across seeded market paths.
                </p>
              </div>
              <button type="button" className="ghost-button" onClick={onRun}>
                <PlayIcon size={13} />
                Run again
              </button>
            </section>
          )}
          <TimelineLog steps={result.steps} />
        </div>
      ) : null}
    </div>
  );
}
