import { useMemo, useState } from 'react';
import type {
  ParamDefinition,
  RepresentativePathKey,
  ScriptErrorInfo,
  SensitivityResult,
  SimStep,
  SimulationResult,
  SimulationSummary,
} from '../engine/types';
import { formatDuration } from '../lib/format';
import type { DisplayBasis } from '../lib/money';
import { AccountMixChart } from './AccountMixChart';
import { CashFlowChart } from './CashFlowChart';
import {
  ActivityIcon,
  AlertIcon,
  DownloadIcon,
  FlagIcon,
  LayersIcon,
  PinIcon,
  PlayIcon,
  TableIcon,
  TargetIcon,
  XIcon,
} from './Icons';
import { KpiCards, StickyKpiRibbon } from './KpiCards';
import { LedgerTable } from './LedgerTable';
import { MonteCarloChart } from './MonteCarloChart';
import { NetWorthChart } from './NetWorthChart';
import { SensitivityChart } from './SensitivityChart';
import { TimelineLog } from './TimelineLog';
import { YearInspector } from './YearInspector';

export type ResultsTab = 'overview' | 'cashflow' | 'accounts' | 'sensitivity' | 'ledger' | 'log';

export interface PinnedBaseline {
  label: string;
  steps: SimStep[];
  summary: SimulationSummary;
}

interface ResultsPaneProps {
  result: SimulationResult | null;
  currency: string;
  stale: boolean;
  error: ScriptErrorInfo | null;
  running: boolean;
  elapsedMs: number;
  lastRunInfo: { runs: number; elapsedMs: number; ranAt: string } | null;
  paramDefinitions: ParamDefinition[];
  baseline: PinnedBaseline | null;
  onPinBaseline: (steps: SimStep[], summary: SimulationSummary) => void;
  onUnpinBaseline: () => void;
  sensitivity: SensitivityResult | null;
  sensitivityRunning: boolean;
  onRunSensitivity: () => void;
  onJumpToError: (line: number, column?: number) => void;
  onExportCsv: () => void;
  onRun: () => void;
}

const PATH_ORDER: RepresentativePathKey[] = ['p50', 'deterministic', 'p10', 'p90', 'run0'];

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
  paramDefinitions,
  baseline,
  onPinBaseline,
  onUnpinBaseline,
  sensitivity,
  sensitivityRunning,
  onRunSensitivity,
  onJumpToError,
  onExportCsv,
  onRun,
}: ResultsPaneProps) {
  const [activeTab, setActiveTab] = useState<ResultsTab>('overview');
  const [basis, setBasis] = useState<DisplayBasis>('real');
  const [pathKey, setPathKey] = useState<RepresentativePathKey>('p50');
  const [selectedStepIndex, setSelectedStepIndex] = useState<number | null>(null);

  const location = error ? formatLocation(error) : null;

  const repPaths = result?.monteCarlo?.representativePaths;
  const availablePaths = useMemo(() => {
    if (!repPaths) return [];
    return PATH_ORDER.flatMap((key) => (repPaths[key] ? [repPaths[key]!] : []));
  }, [repPaths]);

  const { activeSteps, activeSummary, activePathLabel } = useMemo(() => {
    if (!result) {
      return {
        activeSteps: [] as SimStep[],
        activeSummary: null as SimulationSummary | null,
        activePathLabel: null as string | null,
      };
    }
    if (repPaths) {
      const chosen = repPaths[pathKey] ?? repPaths.p50 ?? repPaths.deterministic ?? repPaths.run0;
      if (chosen) {
        return {
          activeSteps: chosen.steps,
          activeSummary: chosen.summary,
          activePathLabel: chosen.label,
        };
      }
    }
    return {
      activeSteps: result.steps,
      activeSummary: result.summary,
      activePathLabel: null,
    };
  }, [result, repPaths, pathKey]);

  const clampedStepIndex =
    selectedStepIndex !== null && selectedStepIndex >= 0 && selectedStepIndex < activeSteps.length
      ? selectedStepIndex
      : null;

  const totalEventsCount = useMemo(
    () =>
      activeSteps.reduce(
        (sum, step) => sum + step.milestones.length + step.events.length,
        0,
      ),
    [activeSteps],
  );

  return (
    <div className="results-inner">
      <div
        className={running ? 'results-progress-bar active' : 'results-progress-bar'}
        aria-hidden="true"
      />
      <header className="results-toolbar">
        <div className="results-title-group">
          <h1 className="results-title">Projection</h1>
          <span className="run-meta" role={running ? 'status' : undefined}>
            {running ? (
              <>
                <span className="pulse-dot" aria-hidden="true" />
                Running · {formatDuration(elapsedMs)}
              </>
            ) : result && lastRunInfo ? (
              <>
                {lastRunInfo.runs === 1
                  ? 'Deterministic'
                  : `${lastRunInfo.runs.toLocaleString()} MC runs`}{' '}
                · {formatDuration(lastRunInfo.elapsedMs)}
                {activeSteps.length > 0 ? ` · ${activeSteps.length} yrs` : ''}
              </>
            ) : null}
          </span>
          {stale && !running ? (
            <button
              type="button"
              className="stale-pill"
              onClick={onRun}
              title="Run with the current script and settings"
            >
              Inputs changed · refresh
            </button>
          ) : null}
        </div>
        <div className="results-toolbar-actions">
          <div className="segmented" role="group" aria-label="Dollar display basis">
            <button
              type="button"
              className={basis === 'real' ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => setBasis('real')}
              title="Display values in today's inflation-adjusted purchasing power"
            >
              Today&apos;s $
            </button>
            <button
              type="button"
              className={basis === 'nominal' ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => setBasis('nominal')}
              title="Display values in future inflated nominal dollars"
            >
              Future $
            </button>
          </div>

          {baseline ? (
            <button
              type="button"
              className="pin-pill active"
              onClick={onUnpinBaseline}
              title={`Comparing against "${baseline.label}". Click to unpin.`}
            >
              <PinIcon size={13} />
              <span className="pin-pill-label">vs. {baseline.label}</span>
              <XIcon size={12} />
            </button>
          ) : (
            <button
              type="button"
              className="ghost-button compact-button"
              onClick={() => {
                if (activeSummary && activeSteps.length > 0) {
                  onPinBaseline(activeSteps, activeSummary);
                }
              }}
              disabled={!result || activeSteps.length === 0}
              title="Pin this run as a baseline to compare A/B deltas and ghost curves"
            >
              <PinIcon size={13} />
              Pin baseline
            </button>
          )}

          <button
            type="button"
            className="ghost-button compact-button"
            onClick={onExportCsv}
            disabled={!result || activeSteps.length === 0}
            title="Export primary time series as CSV"
          >
            <DownloadIcon size={13} />
            CSV
          </button>
        </div>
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
              {location && error.line !== undefined ? (
                <button
                  type="button"
                  className="error-chip error-chip-link"
                  onClick={() => onJumpToError(error.line!, error.column)}
                  title="Jump to error in Code editor"
                >
                  {location} ↗
                </button>
              ) : null}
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

      {!result && !error ? (
        <div className="empty-state">
          <span className="empty-icon">
            <PlayIcon size={22} />
          </span>
          <h2>Run a scenario to see your projection</h2>
          <p>
            Your script executes inside a sandboxed Web Worker. Tweak sliders in Controls, pick a
            template, or press Run.
          </p>
        </div>
      ) : null}

      {!result && error ? (
        <div className="empty-state empty-error">
          <span className="empty-icon">
            <AlertIcon size={22} />
          </span>
          <h2>The scenario did not produce results</h2>
          <p>Click the error line link above to jump directly to the bug in Code.</p>
        </div>
      ) : null}

      {result && activeSummary ? (
        <>
          <div className="results-sticky-header">
            <StickyKpiRibbon
              summary={activeSummary}
              steps={activeSteps}
              currency={currency}
              basis={basis}
              baselineSummary={baseline?.summary}
              baselineSteps={baseline?.steps}
            />

            <div className="results-subbar">
              <nav className="results-tabs" role="tablist" aria-label="Projection views">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'overview'}
                  className={activeTab === 'overview' ? 'results-tab active' : 'results-tab'}
                  onClick={() => setActiveTab('overview')}
                >
                  <TargetIcon size={13} />
                  Overview
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'cashflow'}
                  className={activeTab === 'cashflow' ? 'results-tab active' : 'results-tab'}
                  onClick={() => setActiveTab('cashflow')}
                >
                  Cash Flow
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'accounts'}
                  className={activeTab === 'accounts' ? 'results-tab active' : 'results-tab'}
                  onClick={() => setActiveTab('accounts')}
                >
                  <LayersIcon size={13} />
                  Accounts
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'sensitivity'}
                  className={activeTab === 'sensitivity' ? 'results-tab active' : 'results-tab'}
                  onClick={() => setActiveTab('sensitivity')}
                >
                  <ActivityIcon size={13} />
                  Sensitivity
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'ledger'}
                  className={activeTab === 'ledger' ? 'results-tab active' : 'results-tab'}
                  onClick={() => setActiveTab('ledger')}
                >
                  <TableIcon size={13} />
                  Ledger
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'log'}
                  className={activeTab === 'log' ? 'results-tab active' : 'results-tab'}
                  onClick={() => setActiveTab('log')}
                >
                  <FlagIcon size={13} />
                  Log ({totalEventsCount})
                </button>
              </nav>

              {availablePaths.length > 0 ? (
                <div className="mc-path-bar" role="group" aria-label="Monte Carlo trajectory path">
                  <span className="mc-path-label">Path:</span>
                  {availablePaths.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={
                        (activePathLabel === item.label ? 'mc-path-pill active' : 'mc-path-pill')
                      }
                      onClick={() => setPathKey(item.key)}
                      title={
                        item.runIndex !== null
                          ? `${item.label} (Monte Carlo run #${item.runIndex})`
                          : 'Deterministic expected-return path'
                      }
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className={stale ? 'results-content results-stale' : 'results-content'}>
            {clampedStepIndex !== null ? (
              <YearInspector
                steps={activeSteps}
                stepIndex={clampedStepIndex}
                currency={currency}
                basis={basis}
                onSelectStep={setSelectedStepIndex}
                onClose={() => setSelectedStepIndex(null)}
              />
            ) : null}

            {activeTab === 'overview' ? (
              <>
                <KpiCards
                  summary={activeSummary}
                  steps={activeSteps}
                  currency={currency}
                  basis={basis}
                  baselineSummary={baseline?.summary}
                  baselineSteps={baseline?.steps}
                />
                <NetWorthChart
                  steps={activeSteps}
                  currency={currency}
                  basis={basis}
                  baselineSteps={baseline?.steps}
                  baselineLabel={baseline?.label}
                  selectedStepIndex={clampedStepIndex}
                  onSelectStep={setSelectedStepIndex}
                />
                {result.monteCarlo ? (
                  <MonteCarloChart
                    monteCarlo={result.monteCarlo}
                    steps={activeSteps}
                    currency={currency}
                    basis={basis}
                    onSelectStep={setSelectedStepIndex}
                  />
                ) : null}
                <CashFlowChart
                  steps={activeSteps}
                  currency={currency}
                  basis={basis}
                  onSelectStep={setSelectedStepIndex}
                />
                {!result.monteCarlo ? (
                  <section className="mc-hint" aria-label="Monte Carlo hint">
                    <div>
                      <h2 className="chart-title">Monte Carlo stress test</h2>
                      <p className="chart-subtitle">
                        Select 100 or 1,000 runs in the left panel to inspect p10–p90 fan bands,
                        median/unlucky path trajectories, and success rate.
                      </p>
                    </div>
                    <button type="button" className="ghost-button" onClick={onRun}>
                      <PlayIcon size={13} />
                      Run again
                    </button>
                  </section>
                ) : null}
              </>
            ) : null}

            {activeTab === 'cashflow' ? (
              <CashFlowChart
                steps={activeSteps}
                currency={currency}
                basis={basis}
                onSelectStep={setSelectedStepIndex}
              />
            ) : null}

            {activeTab === 'accounts' ? (
              <AccountMixChart
                steps={activeSteps}
                accountMeta={result.accountMeta}
                currency={currency}
                basis={basis}
                selectedStepIndex={clampedStepIndex}
                onSelectStep={setSelectedStepIndex}
              />
            ) : null}

            {activeTab === 'sensitivity' ? (
              <SensitivityChart
                sensitivity={sensitivity}
                running={sensitivityRunning}
                paramDefinitions={paramDefinitions}
                currency={currency}
                onRunSweep={onRunSensitivity}
              />
            ) : null}

            {activeTab === 'ledger' ? (
              <LedgerTable
                steps={activeSteps}
                currency={currency}
                basis={basis}
                selectedStepIndex={clampedStepIndex}
                onSelectStep={setSelectedStepIndex}
              />
            ) : null}

            {activeTab === 'log' ? <TimelineLog steps={activeSteps} /> : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
