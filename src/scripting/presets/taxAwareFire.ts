export const taxAwareFireCode = `/**
 * Full FIRE with Tax-Aware Withdrawal Order
 * Builds a bond tent before retiring at 55, then uses withdrawOrdered
 * across taxable, TFSA, and RRSP accounts while gliding equity exposure up.
 */
/** @type {FireConfig} */
const config = {
  startAge: 50,
  endAge: 95,
  startYear: 2026,
  stepSize: "year",
  currency: "CAD",
  inflationRate: 0.025,
  swr: 0.04,
  retirementAge: 55,
  seed: 42,
  initialPhase: "accumulating",
  fireExpenses: { lean: 50000, standard: 70000, fat: 110000 },
  allocation: { equities: 0.85, bonds: 0.15 },
  market: {
    equities: { expectedReturn: 0.075, volatility: 0.16 },
    bonds: { expectedReturn: 0.028, volatility: 0.055 },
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
  fx: { CAD: 1, USD: 0.74 },
  accounts: [
    { id: "cash", balance: 30000, taxTreatment: "taxable", accessibleAge: 0, cashEquivalent: true },
    { id: "taxable", balance: 250000, taxTreatment: "taxable", accessibleAge: 0 },
    { id: "tfsa", balance: 120000, taxTreatment: "tax_free", accessibleAge: 18 },
    { id: "rrsp", balance: 1000000, taxTreatment: "tax_deferred", accessibleAge: 60 }
  ],
  incomes: [
    { id: "salary", amount: 140000, active: true, taxable: true, inflationIndexed: true }
  ],
  expenseBuckets: [
    { id: "living", amount: 48000, inflationIndexed: true },
    { id: "travel", amount: 12000, inflationIndexed: true, discretionary: true },
    { id: "healthcare", amount: 10000, inflationIndexed: true }
  ],
  params: [
    {
      id: "retirementAge", type: "number", label: "Retirement age", default: 55,
      min: 50, max: 65, step: 1, unit: "yrs", group: "Retirement Plan"
    },
    {
      id: "bondTent", type: "toggle", label: "Bond tent + glidepath", default: true,
      group: "Retirement Plan", description: "De-risk before retiring, then raise equities gradually."
    },
    {
      id: "tentYears", type: "number", label: "Bond tent lead time", default: 2,
      min: 1, max: 5, step: 1, unit: "yrs", group: "Retirement Plan",
      showIf: { bondTent: true }
    },
    {
      id: "withdrawalOrder", type: "select", label: "Withdrawal order", default: "taxable,tfsa,rrsp",
      group: "Retirement Plan",
      description: "Accounts are tapped in this order; inaccessible accounts are skipped.",
      options: [
        { label: "Taxable -> TFSA -> RRSP", value: "taxable,tfsa,rrsp" },
        { label: "RRSP -> Taxable -> TFSA", value: "rrsp,taxable,tfsa" },
        { label: "TFSA -> Taxable -> RRSP", value: "tfsa,taxable,rrsp" }
      ]
    }
  ],
  withdrawalOrder: ["taxable", "tfsa", "rrsp"],
  cashAccount: "cash"
};

const PERIODS_PER_YEAR = config.stepSize === "month" ? 12 : 1;
const CASH_BUFFER = 30000;

let tentStarted = false;
let retired = false;
let glideStage = 0;
let firstRrsp = false;

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onInit(sim, actions) {
  tentStarted = false;
  retired = false;
  glideStage = 0;
  firstRrsp = false;
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearStart(sim, actions) {
  const retireAge = Number(sim.param("retirementAge"));
  const tentEnabled = sim.param("bondTent") === true;
  const tentYears = Number(sim.param("tentYears"));

  if (tentEnabled && !tentStarted && sim.age >= retireAge - tentYears && sim.age < retireAge) {
    tentStarted = true;
    actions.setAllocation({ equities: 0.55, bonds: 0.45 });
    actions.markMilestone("Bond tent starts", { color: "#5aa9ff" });
    actions.log("Bond tent: allocation moved to 55/45 " + tentYears + " years before retirement.");
  }

  if (!retired && sim.age >= retireAge) {
    retired = true;
    glideStage = tentEnabled ? 1 : 4;
    actions.setPhase("retired");
    actions.removeIncome("salary");
    actions.setAllocation(tentEnabled ? { equities: 0.60, bonds: 0.40 } : { equities: 0.85, bonds: 0.15 });
    actions.markMilestone("Full FIRE", { color: "#22c55e" });
    actions.log(
      "Full FIRE: retired at " + sim.age +
      (tentEnabled ? " with a 60/40 allocation." : " with an 85/15 allocation.")
    );
  }

  if (!retired) return;

  // Rising equity glidepath after retirement.
  if (tentEnabled) {
    if (glideStage === 1 && sim.age >= retireAge + 3) {
      glideStage = 2;
      actions.setAllocation({ equities: 0.70, bonds: 0.30 });
      actions.log("Glidepath: allocation raised to 70/30.");
    } else if (glideStage === 2 && sim.age >= retireAge + 7) {
      glideStage = 3;
      actions.setAllocation({ equities: 0.80, bonds: 0.20 });
      actions.log("Glidepath: allocation raised to 80/20.");
    } else if (glideStage === 3 && sim.age >= retireAge + 12) {
      glideStage = 4;
      actions.setAllocation({ equities: 0.85, bonds: 0.15 });
      actions.markMilestone("Glidepath complete", { color: "#5aa9ff" });
      actions.log("Glidepath complete: allocation restored to 85/15.");
    }
  }

  // Pre-fund this year's spending from the tax-aware withdrawal order.
  const annualSpend = sim.expense() * PERIODS_PER_YEAR;
  if (annualSpend <= 0) return;
  const order = String(sim.param("withdrawalOrder"))
    .split(",")
    .map(function (id) { return id.trim(); })
    .filter(function (id) { return id.length > 0; });
  const result = actions.withdrawOrdered(order, annualSpend, { enforceAccessibleAge: true });
  if (result.remaining > 0.01) {
    actions.log(
      "Unable to fund full spending need; short CA$" + result.remaining.toFixed(0) + ".",
      { level: "warn" }
    );
  }
  const rrspPart = result.byAccount["rrsp"];
  if (!firstRrsp && rrspPart && rrspPart.net > 0) {
    firstRrsp = true;
    actions.markMilestone("First RRSP withdrawal", { color: "#c084fc" });
  }
  actions.log(
    "Tax-aware withdrawal: gross CA$" + result.withdrawn.toFixed(0) +
    ", tax withheld CA$" + result.taxPaid.toFixed(0) + ".",
    { onlyOnRun: 0 }
  );
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearEnd(sim, actions) {
  const excess = sim.balance("cash") - CASH_BUFFER;
  if (excess > 0) {
    actions.transfer("cash", "taxable", excess * 0.5);
    actions.transfer("cash", "tfsa", excess * 0.25);
    actions.transfer("cash", "rrsp", excess * 0.25);
  }
}
`;
