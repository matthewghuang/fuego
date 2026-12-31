export const coastBaristaFullCode = `/**
 * Coast -> Barista -> Full FIRE
 * Accumulate, coast when the coast number is met, go barista part-time,
 * then retire fully with a 10% spending guardrail at -15% equity drawdown.
 */
/** @type {FireConfig} */
const config = {
  startAge: 30,
  endAge: 95,
  startYear: 2026,
  stepSize: "year",
  currency: "CAD",
  inflationRate: 0.025,
  swr: 0.04,
  retirementAge: 60,
  seed: 42,
  initialPhase: "accumulating",
  fireExpenses: { lean: 42000, standard: 60000, fat: 90000 },
  allocation: { equities: 0.85, bonds: 0.15 },
  market: {
    equities: { expectedReturn: 0.08, volatility: 0.17 },
    bonds: { expectedReturn: 0.03, volatility: 0.06 },
    cash: { expectedReturn: 0.01, volatility: 0.01 }
  },
  tax: {
    brackets: [
      { upTo: 55000, rate: 0.20 },
      { upTo: 110000, rate: 0.30 },
      { upTo: 180000, rate: 0.38 },
      { upTo: null, rate: 0.45 }
    ]
  },
  fx: { CAD: 1, USD: 0.74, MXN: 13.5 },
  accounts: [
    { id: "cash", balance: 30000, taxTreatment: "taxable", accessibleAge: 0, cashEquivalent: true },
    { id: "taxable", balance: 100000, taxTreatment: "taxable", accessibleAge: 0 },
    { id: "tfsa", balance: 60000, taxTreatment: "tax_free", accessibleAge: 18 },
    { id: "rrsp", balance: 70000, taxTreatment: "tax_deferred", accessibleAge: 60 }
  ],
  incomes: [
    { id: "salary", amount: 140000, active: true, taxable: true, inflationIndexed: true },
    { id: "rental", amount: 6000, active: false, taxable: true, inflationIndexed: true }
  ],
  expenseBuckets: [
    { id: "living", amount: 44000, inflationIndexed: true },
    { id: "travel", amount: 10000, inflationIndexed: true, discretionary: true },
    { id: "healthcare", amount: 6000, inflationIndexed: true }
  ],
  params: [
    {
      id: "retirementAge", type: "number", label: "Target retirement age", default: 60,
      min: 50, max: 75, step: 1, unit: "yrs", group: "FIRE Settings",
      description: "Age used to discount the Coast FIRE target."
    },
    {
      id: "equityAllocation", type: "slider", label: "Equity allocation", default: 0.85,
      min: 0.4, max: 1, step: 0.05, group: "FIRE Settings",
      description: "Share of invested accounts in equities; the rest is bonds."
    },
    {
      id: "guardrailEnabled", type: "toggle", label: "Drawdown guardrail", default: true,
      group: "FIRE Settings", description: "Cut discretionary spending after a deep equity drawdown."
    },
    {
      id: "guardrailThreshold", type: "percent", label: "Drawdown trigger", default: -0.15,
      min: -0.35, max: -0.05, step: 0.01, group: "FIRE Settings",
      showIf: { guardrailEnabled: true }
    },
    {
      id: "guardrailCutPct", type: "percent", label: "Spending cut", default: 0.1,
      min: 0.02, max: 0.25, step: 0.01, group: "FIRE Settings",
      showIf: { guardrailEnabled: true }
    },
    {
      id: "coastSalary", type: "currency", label: "Coast-phase salary", default: 72000,
      min: 0, step: 500, currency: "CAD", group: "Income"
    },
    {
      id: "baristaSalary", type: "currency", label: "Barista salary", default: 24000,
      min: 0, step: 500, currency: "CAD", group: "Income"
    },
    {
      id: "rentalIncome", type: "currency", label: "Rental income", default: 6000,
      min: 0, step: 500, currency: "CAD", group: "Income"
    }
  ],
  withdrawalOrder: ["taxable", "tfsa", "rrsp"],
  cashAccount: "cash"
};

const PERIODS_PER_YEAR = config.stepSize === "month" ? 12 : 1;

let guardrailActive = false;
let guardrailCutAmount = 0;

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onInit(sim, actions) {
  guardrailActive = false;
  guardrailCutAmount = 0;
  const equity = Number(sim.param("equityAllocation"));
  actions.setAllocation({ equities: equity, bonds: 1 - equity });
  actions.setIncome("rental", Number(sim.param("rentalIncome")), {
    taxable: true,
    active: false,
    inflationIndexed: true
  });
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearStart(sim, actions) {
  const annualSpend = sim.expense() * PERIODS_PER_YEAR;
  const phase = sim.phase();
  const guardrailEnabled = sim.param("guardrailEnabled") === true;
  const threshold = Number(sim.param("guardrailThreshold"));
  const cutPct = Number(sim.param("guardrailCutPct"));

  if (phase === "accumulating") {
    const retirementAge = Number(sim.param("retirementAge"));
    const yearsToRetire = Math.max(0, retirementAge - sim.age);
    const coastTarget = sim.coastFireNumber(annualSpend, yearsToRetire, 0.055, config.swr);
    if (sim.liquidNetWorth() >= coastTarget) {
      actions.setPhase("coast");
      actions.setIncome("salary", Number(sim.param("coastSalary")), {
        taxable: true,
        active: true,
        inflationIndexed: true
      });
      actions.markMilestone("Coast FIRE", { color: "#2dd4bf" });
      actions.log("Coast FIRE: portfolio can coast to full FIRE. Income trimmed to cover spending.");
    }
  } else if (phase === "coast") {
    const baristaIncome = Number(sim.param("baristaSalary")) + Number(sim.param("rentalIncome"));
    const baristaTarget = sim.baristaFireGap(annualSpend, baristaIncome, config.swr);
    if (sim.liquidNetWorth() >= baristaTarget) {
      actions.setPhase("barista");
      actions.setIncome("salary", Number(sim.param("baristaSalary")), {
        taxable: true,
        active: true,
        inflationIndexed: true
      });
      actions.markMilestone("Barista FIRE", { color: "#f59e0b" });
      actions.log("Barista FIRE: part-time income covers part of spending; the portfolio funds the gap.");
    }
  } else if (phase === "barista") {
    const fullTarget = sim.fireNumber(annualSpend, config.swr);
    const drawdownOk = !guardrailEnabled || sim.drawdown("equities") > threshold;
    if (sim.liquidNetWorth() >= fullTarget && drawdownOk) {
      actions.setPhase("retired");
      actions.removeIncome("salary");
      guardrailActive = false;
      guardrailCutAmount = 0;
      actions.markMilestone("Full FIRE", { color: "#22c55e" });
      actions.log("Full FIRE: retired with a drawdown guardrail on discretionary spending.");
    }
  } else if (phase === "retired") {
    if (!guardrailEnabled) return;
    const drawdown = sim.drawdown("equities");
    if (!guardrailActive && drawdown < threshold) {
      guardrailActive = true;
      const travelAnnual = sim.expense("travel") * PERIODS_PER_YEAR;
      guardrailCutAmount = Math.min(annualSpend * cutPct, travelAnnual);
      actions.adjustAnnualExpense(-guardrailCutAmount, "travel");
      actions.log(
        "Guardrail: equity drawdown below " + (threshold * 100).toFixed(0) +
        "%. Spending cut by " + (cutPct * 100).toFixed(0) + "%.",
        { level: "warn" }
      );
    } else if (guardrailActive && drawdown > threshold + 0.1) {
      guardrailActive = false;
      actions.adjustAnnualExpense(guardrailCutAmount, "travel");
      guardrailCutAmount = 0;
      actions.log("Guardrail released: drawdown recovered. Spending restored.");
    }
  }
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearEnd(sim, actions) {
  const excess = sim.balance("cash") - 30000;
  if (excess > 0) {
    actions.transfer("cash", "taxable", excess * 0.4);
    actions.transfer("cash", "tfsa", excess * 0.3);
    actions.transfer("cash", "rrsp", excess * 0.3);
  }
}
`;
