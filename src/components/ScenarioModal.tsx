import { useMemo, useState } from 'react';
import type { SavedPreset } from '../lib/storage';
import {
  DEFAULT_WIZARD_INPUTS,
  generateWizardScript,
  type WizardInputs,
} from '../lib/wizard';
import { PRESETS } from '../scripting/presets';
import {
  CopyIcon,
  FolderIcon,
  PlayIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
  XIcon,
} from './Icons';

interface ScenarioModalProps {
  open: boolean;
  initialTab?: 'library' | 'wizard';
  activePresetId: string;
  savedPresets: SavedPreset[];
  onClose: () => void;
  onSelectPreset: (id: string) => void;
  onDuplicatePreset: (name: string, code: string, description?: string) => void;
  onDeletePreset: (id: string) => void;
  onCreateFromWizard: (name: string, code: string) => void;
}

export function ScenarioModal({
  open,
  initialTab = 'library',
  activePresetId,
  savedPresets,
  onClose,
  onSelectPreset,
  onDuplicatePreset,
  onDeletePreset,
  onCreateFromWizard,
}: ScenarioModalProps) {
  const [tab, setTab] = useState<'library' | 'wizard'>(initialTab);
  const [query, setQuery] = useState('');
  const [wizard, setWizard] = useState<WizardInputs>(DEFAULT_WIZARD_INPUTS);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredBuiltins = useMemo(() => {
    if (!normalizedQuery) return PRESETS;
    return PRESETS.filter(
      (preset) =>
        preset.name.toLowerCase().includes(normalizedQuery) ||
        preset.description.toLowerCase().includes(normalizedQuery) ||
        preset.tags.some((tag) => tag.toLowerCase().includes(normalizedQuery)),
    );
  }, [normalizedQuery]);

  const filteredSaved = useMemo(() => {
    if (!normalizedQuery) return savedPresets;
    return savedPresets.filter(
      (preset) =>
        preset.name.toLowerCase().includes(normalizedQuery) ||
        (preset.description ?? '').toLowerCase().includes(normalizedQuery),
    );
  }, [savedPresets, normalizedQuery]);

  if (!open) return null;

  const updateNum = (field: keyof WizardInputs, raw: string, min = 0) => {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      setWizard((prev) => ({ ...prev, [field]: Math.max(min, parsed) }));
    }
  };

  const handleWizardSubmit = () => {
    const code = generateWizardScript(wizard);
    onCreateFromWizard(wizard.scenarioName.trim() || 'My Personal FIRE Plan', code);
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Scenario switcher and quick start wizard"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <header className="modal-header">
          <div className="modal-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'library'}
              className={tab === 'library' ? 'modal-tab active' : 'modal-tab'}
              onClick={() => setTab('library')}
            >
              <FolderIcon size={14} />
              Scenarios ({PRESETS.length + savedPresets.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'wizard'}
              className={tab === 'wizard' ? 'modal-tab active' : 'modal-tab'}
              onClick={() => setTab('wizard')}
            >
              <SparklesIcon size={14} />
              Quick Start Wizard
            </button>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close scenario modal"
          >
            <XIcon size={16} />
          </button>
        </header>

        {tab === 'library' ? (
          <div className="modal-body">
            <div className="modal-search">
              <SearchIcon size={14} />
              <input
                type="text"
                className="modal-search-input"
                placeholder="Search scenarios by title, strategy, or tag…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                autoFocus
              />
            </div>

            {filteredSaved.length > 0 ? (
              <section className="scenario-section">
                <h3 className="scenario-section-title">Saved Scenarios</h3>
                <div className="scenario-grid">
                  {filteredSaved.map((preset) => {
                    const active = preset.id === activePresetId;
                    return (
                      <article
                        key={preset.id}
                        className={active ? 'scenario-card active' : 'scenario-card'}
                      >
                        <div className="scenario-card-top">
                          <h4 className="scenario-card-title">{preset.name}</h4>
                          <span className="scenario-tag scenario-tag-custom">Saved</span>
                        </div>
                        <p className="scenario-card-desc">
                          {preset.description || 'Custom saved scenario'}
                        </p>
                        <div className="scenario-card-actions">
                          <button
                            type="button"
                            className="run-button compact-run"
                            onClick={() => {
                              onSelectPreset(preset.id);
                              onClose();
                            }}
                          >
                            <PlayIcon size={12} />
                            {active ? 'Active' : 'Open'}
                          </button>
                          <button
                            type="button"
                            className="ghost-button compact-button"
                            onClick={() => {
                              onDuplicatePreset(`${preset.name} (Copy)`, preset.code, preset.description);
                              onClose();
                            }}
                            title="Duplicate & customize"
                          >
                            <CopyIcon size={12} />
                            Duplicate
                          </button>
                          <button
                            type="button"
                            className="icon-button icon-danger"
                            onClick={() => onDeletePreset(preset.id)}
                            aria-label={`Delete ${preset.name}`}
                            title="Delete saved scenario"
                          >
                            <TrashIcon size={13} />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ) : null}

            <section className="scenario-section">
              <h3 className="scenario-section-title">Built-in Templates</h3>
              <div className="scenario-grid">
                {filteredBuiltins.map((preset) => {
                  const active = preset.id === activePresetId;
                  return (
                    <article
                      key={preset.id}
                      className={active ? 'scenario-card active' : 'scenario-card'}
                    >
                      <div className="scenario-card-top">
                        <h4 className="scenario-card-title">{preset.name}</h4>
                      </div>
                      <div className="scenario-tags">
                        {preset.tags.map((tag) => (
                          <span className="scenario-tag" key={tag}>
                            {tag}
                          </span>
                        ))}
                      </div>
                      <p className="scenario-card-desc">{preset.description}</p>
                      <div className="scenario-card-actions">
                        <button
                          type="button"
                          className="run-button compact-run"
                          onClick={() => {
                            onSelectPreset(preset.id);
                            onClose();
                          }}
                        >
                          <PlayIcon size={12} />
                          {active ? 'Active' : 'Load'}
                        </button>
                        <button
                          type="button"
                          className="ghost-button compact-button"
                          onClick={() => {
                            onDuplicatePreset(`${preset.name} (Custom)`, preset.code, preset.description);
                            onClose();
                          }}
                        >
                          <CopyIcon size={12} />
                          Duplicate
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
              {filteredBuiltins.length === 0 && filteredSaved.length === 0 ? (
                <p className="scenario-empty">No scenarios match "{query}".</p>
              ) : null}
            </section>
          </div>
        ) : (
          <div className="modal-body wizard-body">
            <p className="wizard-intro">
              Enter your baseline numbers to generate a clean, customizable Fuego scenario with live
              Controls sliders.
            </p>
            <div className="wizard-grid">
              <label className="wizard-field wizard-field-wide">
                <span>Scenario name</span>
                <input
                  type="text"
                  className="text-input"
                  value={wizard.scenarioName}
                  onChange={(e) => setWizard((prev) => ({ ...prev, scenarioName: e.target.value }))}
                />
              </label>

              <label className="wizard-field">
                <span>Currency</span>
                <select
                  className="select-input"
                  value={wizard.currency}
                  onChange={(e) =>
                    setWizard((prev) => ({
                      ...prev,
                      currency: e.target.value as WizardInputs['currency'],
                    }))
                  }
                >
                  <option value="CAD">CAD ($)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                </select>
              </label>

              <label className="wizard-field">
                <span>Current age</span>
                <input
                  type="number"
                  className="text-input"
                  min={18}
                  max={80}
                  value={wizard.startAge}
                  onChange={(e) => updateNum('startAge', e.target.value, 18)}
                />
              </label>

              <label className="wizard-field">
                <span>Planning horizon (age)</span>
                <input
                  type="number"
                  className="text-input"
                  min={50}
                  max={110}
                  value={wizard.endAge}
                  onChange={(e) => updateNum('endAge', e.target.value, 50)}
                />
              </label>

              <label className="wizard-field">
                <span>Annual income</span>
                <input
                  type="number"
                  className="text-input"
                  step={2500}
                  min={0}
                  value={wizard.annualIncome}
                  onChange={(e) => updateNum('annualIncome', e.target.value, 0)}
                />
              </label>

              <label className="wizard-field">
                <span>Annual living expenses</span>
                <input
                  type="number"
                  className="text-input"
                  step={1000}
                  min={5000}
                  value={wizard.annualExpenses}
                  onChange={(e) => updateNum('annualExpenses', e.target.value, 5000)}
                />
              </label>

              <label className="wizard-field">
                <span>Cash & taxable savings</span>
                <input
                  type="number"
                  className="text-input"
                  step={1000}
                  min={0}
                  value={wizard.liquidSavings}
                  onChange={(e) => updateNum('liquidSavings', e.target.value, 0)}
                />
              </label>

              <label className="wizard-field">
                <span>Tax-free savings (TFSA/Roth)</span>
                <input
                  type="number"
                  className="text-input"
                  step={1000}
                  min={0}
                  value={wizard.taxFreeSavings}
                  onChange={(e) => updateNum('taxFreeSavings', e.target.value, 0)}
                />
              </label>

              <label className="wizard-field">
                <span>Total debt (e.g. student loans)</span>
                <input
                  type="number"
                  className="text-input"
                  step={1000}
                  min={0}
                  value={wizard.debtBalance}
                  onChange={(e) => updateNum('debtBalance', e.target.value, 0)}
                />
              </label>

              <label className="wizard-field">
                <span>Debt interest rate (%)</span>
                <input
                  type="number"
                  className="text-input"
                  step={0.5}
                  min={0}
                  max={25}
                  value={wizard.debtRatePct}
                  onChange={(e) => updateNum('debtRatePct', e.target.value, 0)}
                />
              </label>

              <label className="wizard-field">
                <span>Safe withdrawal rate (%)</span>
                <input
                  type="number"
                  className="text-input"
                  step={0.25}
                  min={2.5}
                  max={6}
                  value={wizard.swrPct}
                  onChange={(e) => updateNum('swrPct', e.target.value, 2.5)}
                />
              </label>

              <label className="wizard-toggle-row wizard-field-wide">
                <input
                  type="checkbox"
                  checked={wizard.includePartner}
                  onChange={(e) =>
                    setWizard((prev) => ({ ...prev, includePartner: e.target.checked }))
                  }
                />
                <span>Include partner income (dual-income household)</span>
              </label>

              {wizard.includePartner ? (
                <label className="wizard-field wizard-field-wide">
                  <span>Partner annual income</span>
                  <input
                    type="number"
                    className="text-input"
                    step={2500}
                    min={0}
                    value={wizard.partnerIncome}
                    onChange={(e) => updateNum('partnerIncome', e.target.value, 0)}
                  />
                </label>
              ) : null}
            </div>

            <div className="wizard-footer">
              <button type="button" className="ghost-button" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="run-button" onClick={handleWizardSubmit}>
                <SparklesIcon size={14} />
                Generate & Run Scenario
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
