export interface WizardInputs {
  scenarioName: string;
  currency: 'CAD' | 'USD' | 'EUR' | 'GBP';
  startAge: number;
  endAge: number;
  annualIncome: number;
  annualExpenses: number;
  liquidSavings: number;
  taxFreeSavings: number;
  debtBalance: number;
  debtRatePct: number;
  swrPct: number;
  includePartner: boolean;
  partnerIncome: number;
}

export const DEFAULT_WIZARD_INPUTS: WizardInputs = {
  scenarioName: 'My Personal FIRE Plan',
  currency: 'CAD',
  startAge: 28,
  endAge: 90,
  annualIncome: 85000,
  annualExpenses: 48000,
  liquidSavings: 25000,
  taxFreeSavings: 35000,
  debtBalance: 15000,
  debtRatePct: 0,
  swrPct: 4.0,
  includePartner: false,
  partnerIncome: 70000,
};

export function generateWizardScript(inputs: WizardInputs): string {
  const startYear = new Date().getFullYear();
  const safeName = inputs.scenarioName.trim() || 'My Personal FIRE Plan';
  const swr = Number((inputs.swrPct / 100).toFixed(4));
  const debtRate = Number((inputs.debtRatePct / 100).toFixed(4));
  const leanSpend = Math.round(inputs.annualExpenses * 0.75);
  const fatSpend = Math.round(inputs.annualExpenses * 1.5);
  const cashStart = Math.min(10000, Math.round(inputs.liquidSavings * 0.35));
  const taxableStart = Math.max(0, Math.round(inputs.liquidSavings - cashStart));
  const tfsaStart = Math.max(0, Math.round(inputs.taxFreeSavings));
  const hasDebt = inputs.debtBalance > 0;
  const debtType = debtRate <= 0.0001 ? 'deferred_zero_interest' : 'amortizing';

  return `/**
 * ${safeName}
 * Generated with Fuego Quick Start Wizard — tweak any slider in Controls or edit code directly.
 */

/** @type {FireConfig} */
const config = {
  startAge: ${Math.round(inputs.startAge)},
  endAge: ${Math.round(inputs.endAge)},
  startYear: ${startYear},
  stepSize: "year",
  currency: "${inputs.currency}",
  inflationRate: 0.025,
  swr: ${swr},
  retirementAge: 60,
  seed: 42,
  initialPhase: "accumulating",
  fireExpenses: { lean: ${leanSpend}, standard: ${Math.round(inputs.annualExpenses)}, fat: ${fatSpend} },
  allocation: { equities: 0.85, bonds: 0.15 },
  market: {
    equities: { expectedReturn: 0.068, volatility: 0.165 },
    bonds: { expectedReturn: 0.026, volatility: 0.055 },
    cash: { expectedReturn: 0.01, volatility: 0.01 }
  },
  tax: {
    brackets: [
      { upTo: 16000, rate: 0.0 },
      { upTo: 55000, rate: 0.20 },
      { upTo: 110000, rate: 0.30 },
      { upTo: 175000, rate: 0.38 },
      { upTo: null, rate: 0.45 }
    ]
  },
  accounts: [
    { id: "chequing", balance: ${cashStart}, taxTreatment: "taxable", accessibleAge: 0, cashEquivalent: true },
    { id: "tfsa", balance: ${tfsaStart}, taxTreatment: "tax_free", accessibleAge: 18 },
    { id: "rrsp", balance: 0, taxTreatment: "tax_deferred", accessibleAge: 0 },
    { id: "taxable", balance: ${taxableStart}, taxTreatment: "taxable", accessibleAge: 0 }
  ],
  incomes: [
    { id: "salary", amount: ${Math.round(inputs.annualIncome)}, active: true, taxable: true, inflationIndexed: true }${
      inputs.includePartner
        ? `,\n    { id: "partner_salary", amount: ${Math.round(inputs.partnerIncome)}, active: true, taxable: true, inflationIndexed: true }`
        : ''
    }
  ],
  expenseBuckets: [
    { id: "housing", amount: ${Math.round(inputs.annualExpenses * 0.45)}, inflationIndexed: true },
    { id: "living", amount: ${Math.round(inputs.annualExpenses * 0.35)}, inflationIndexed: true },
    { id: "discretionary", amount: ${Math.round(inputs.annualExpenses * 0.20)}, discretionary: true, inflationIndexed: true }
  ],
  cashAccount: "chequing",
  withdrawalOrder: ["taxable", "rrsp", "tfsa"],
  params: [
    {
      id: "annualIncome", type: "currency", label: "Your annual income",
      default: ${Math.round(inputs.annualIncome)}, min: 20000, max: 350000, step: 2500, currency: "${inputs.currency}", group: "Income & Spending"
    },${
      inputs.includePartner
        ? `
    {
      id: "partnerIncome", type: "currency", label: "Partner annual income",
      default: ${Math.round(inputs.partnerIncome)}, min: 0, max: 300000, step: 2500, currency: "${inputs.currency}", group: "Income & Spending"
    },`
        : ''
    }
    {
      id: "realRaisePct", type: "percent", label: "Annual real raise",
      default: 0.015, min: 0, max: 0.05, step: 0.005, group: "Income & Spending"
    },
    {
      id: "annualExpenses", type: "currency", label: "Annual living expenses",
      default: ${Math.round(inputs.annualExpenses)}, min: 20000, max: 200000, step: 1000, currency: "${inputs.currency}", group: "Income & Spending"
    },
    {
      id: "swr", type: "percent", label: "Safe withdrawal rate",
      default: ${swr}, min: 0.03, max: 0.05, step: 0.0025, group: "FIRE Strategy"
    },
    {
      id: "equitiesWeight", type: "percent", label: "Equity allocation (working)",
      default: 0.85, min: 0.4, max: 1.0, step: 0.05, group: "FIRE Strategy"
    },
    {
      id: "guardrailEnabled", type: "toggle", label: "10% drawdown spending guardrail",
      default: true, group: "FIRE Strategy"
    }${
      hasDebt
        ? `,
    {
      id: "annualDebtPayment", type: "currency", label: "Annual debt payment",
      default: ${Math.max(1200, Math.round(inputs.debtBalance / 10))}, min: 600, max: ${Math.max(12000, Math.round(inputs.debtBalance))}, step: 250, currency: "${inputs.currency}", group: "Debt"
    }`
        : ''
    }
  ]
};

let coastHit = false;
let retired = false;
let guardrailActive = false;${hasDebt ? '\nlet debtPaidOff = false;' : ''}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onInit(sim, actions) {
  coastHit = false;
  retired = false;
  guardrailActive = false;${
    hasDebt
      ? `
  debtPaidOff = false;
  actions.addDebt("primary-debt", ${Math.round(inputs.debtBalance)}, ${debtRate}, 10, {
    currency: "${inputs.currency}",
    paymentType: "${debtType}",
    minimumPayment: 0,
    nominal: true
  });`
      : ''
  }
  const eq = Number(sim.param("equitiesWeight"));
  actions.setAllocation({ equities: eq, bonds: Math.max(0, 1 - eq) });
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearStart(sim, actions) {
  const baseExpenses = Number(sim.param("annualExpenses"));
  const swr = Number(sim.param("swr"));
  const guardrailOn = sim.param("guardrailEnabled") === true;

  if (retired && guardrailOn) {
    const dd = sim.drawdown("equities");
    if (!guardrailActive && dd < -0.15) {
      guardrailActive = true;
      actions.log("Drawdown guardrail: trimming spending by 10%.", { level: "warn", onlyOnRun: 0 });
    } else if (guardrailActive && dd > -0.05) {
      guardrailActive = false;
    }
  } else {
    guardrailActive = false;
  }

  const spend = guardrailActive ? baseExpenses * 0.9 : baseExpenses;
  actions.setExpenseBucket("housing", spend * 0.45);
  actions.setExpenseBucket("living", spend * 0.35);
  actions.setExpenseBucket("discretionary", spend * 0.20, { discretionary: true });

  if (!retired) {
    const raise = Number(sim.param("realRaisePct"));
    const yearsWorked = Math.max(0, sim.year - config.startYear);
    const salary = Number(sim.param("annualIncome")) * Math.pow(1 + raise, yearsWorked);
    actions.setIncome("salary", salary, { active: true, taxable: true, inflationIndexed: true });${
      inputs.includePartner
        ? `
    const partnerSalary = Number(sim.param("partnerIncome")) * Math.pow(1 + raise, yearsWorked);
    actions.setIncome("partner_salary", partnerSalary, { active: true, taxable: true, inflationIndexed: true });`
        : ''
    }

    const coastTarget = sim.coastFireNumber(baseExpenses, Math.max(0, 60 - sim.age), 0.05, swr);
    if (!coastHit && sim.liquidNetWorth() - sim.totalDebt() >= coastTarget) {
      coastHit = true;
      actions.markMilestone("Coast FIRE", { color: "#2dd4bf" });
      actions.log("Reached Coast FIRE at age " + sim.age.toFixed(0) + ".", { onlyOnRun: 0 });
    }

    const fireTarget = sim.fireNumber(baseExpenses, swr);
    if (sim.liquidNetWorth() - sim.totalDebt() >= fireTarget) {
      retired = true;
      actions.removeIncome("salary");${inputs.includePartner ? '\n      actions.removeIncome("partner_salary");' : ''}
      actions.setPhase("retired");
      actions.setAllocation({ equities: 0.70, bonds: 0.30 });
      actions.markMilestone("Full FIRE", { color: "#22c55e" });
      actions.log("Reached Full FIRE at age " + sim.age.toFixed(0) + "!", { onlyOnRun: 0 });
    }
  }

  if (retired) {
    const need = Math.max(0, spend - sim.balance("chequing"));
    if (need > 0) {
      actions.withdrawOrdered(["taxable", "rrsp", "tfsa"], need, { enforceAccessibleAge: true });
    }
  }
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearEnd(sim, actions) {${
    hasDebt
      ? `
  if (sim.debtBalance("primary-debt") > 0.01) {
    const pay = Number(sim.param("annualDebtPayment")) / sim.inflationFactor();
    const res = actions.payDebt("primary-debt", pay, "chequing");
    if (res.remainingBalance <= 0.01 && !debtPaidOff) {
      debtPaidOff = true;
      actions.markMilestone("Debt Free", { color: "#22c55e" });
    }
  }
`
      : ''
  }
  if (retired) return;
  let excess = sim.balance("chequing") - 10000;
  if (excess <= 0) return;

  const toTfsa = Math.min(excess, ${inputs.includePartner ? 14000 : 7000});
  if (toTfsa > 0) {
    actions.transfer("chequing", "tfsa", toTfsa);
    excess -= toTfsa;
  }
  const toRrsp = Math.min(excess, Math.min(${inputs.includePartner ? 60000 : 31560}, sim.income() * 0.18));
  if (toRrsp > 0) {
    actions.transfer("chequing", "rrsp", toRrsp);
    excess -= toRrsp;
  }
  if (excess > 0) {
    actions.transfer("chequing", "taxable", excess);
  }
}
`;
}
