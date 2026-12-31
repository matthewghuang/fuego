export const sabbaticalCode = `/**
 * Career Sabbatical + 0%-Interest Student Loan
 * One unpaid year at age 33 funded from cash/taxable, with minimum
 * payments on a deferred zero-interest student loan.
 */
/** @type {FireConfig} */
const config = {
  startAge: 28,
  endAge: 80,
  startYear: 2026,
  stepSize: "year",
  currency: "CAD",
  inflationRate: 0.025,
  swr: 0.04,
  retirementAge: 60,
  seed: 42,
  fireExpenses: { lean: 38000, standard: 47000, fat: 75000 },
  allocation: { equities: 0.80, bonds: 0.20 },
  market: {
    equities: { expectedReturn: 0.07, volatility: 0.16 },
    bonds: { expectedReturn: 0.025, volatility: 0.06 },
    cash: { expectedReturn: 0.01, volatility: 0.01 }
  },
  tax: {
    brackets: [
      { upTo: 55000, rate: 0.20 },
      { upTo: 110000, rate: 0.30 },
      { upTo: null, rate: 0.40 }
    ]
  },
  fx: { CAD: 1, USD: 0.74 },
  accounts: [
    { id: "cash", balance: 30000, taxTreatment: "taxable", accessibleAge: 0, cashEquivalent: true },
    { id: "taxable", balance: 60000, taxTreatment: "taxable", accessibleAge: 0 },
    { id: "tfsa", balance: 35000, taxTreatment: "tax_free", accessibleAge: 18 },
    { id: "rrsp", balance: 50000, taxTreatment: "tax_deferred", accessibleAge: 60 }
  ],
  incomes: [
    { id: "salary", amount: 100000, active: true, taxable: true, inflationIndexed: true }
  ],
  expenseBuckets: [
    { id: "living", amount: 36000, inflationIndexed: true },
    { id: "travel", amount: 6000, inflationIndexed: true, discretionary: true },
    { id: "healthcare", amount: 5000, inflationIndexed: true }
  ],
  params: [
    {
      id: "sabbaticalEnabled", type: "toggle", label: "Take the sabbatical", default: true,
      group: "Sabbatical"
    },
    {
      id: "sabbaticalAge", type: "slider", label: "Sabbatical age", default: 33,
      min: 29, max: 45, step: 1, unit: "yrs", group: "Sabbatical",
      showIf: { sabbaticalEnabled: true }
    },
    {
      id: "sabbaticalTrip", type: "currency", label: "Travel budget", default: 8000,
      min: 0, max: 30000, step: 500, currency: "CAD", group: "Sabbatical",
      showIf: { sabbaticalEnabled: true }
    },
    {
      id: "loanPayment", type: "currency", label: "Annual loan minimum", default: 1800,
      min: 0, max: 6000, step: 100, currency: "CAD", group: "Student Loan"
    },
    {
      id: "retirementAge", type: "number", label: "Retirement age", default: 60,
      min: 50, max: 75, step: 1, unit: "yrs", group: "FIRE Settings"
    }
  ],
  withdrawalOrder: ["taxable", "tfsa", "rrsp"],
  cashAccount: "cash"
};

const SALARY = 100000;
const LOAN_TERM_YEARS = 10;
const CASH_BUFFER = 25000;

let sabbaticalDone = false;
let tripAdded = false;
let loanPaid = false;
let retired = false;

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onInit(sim, actions) {
  sabbaticalDone = false;
  tripAdded = false;
  loanPaid = false;
  retired = false;
  actions.addDebt("student-loan", 18000, 0, LOAN_TERM_YEARS, {
    currency: "CAD",
    paymentType: "deferred_zero_interest",
    minimumPayment: Number(sim.param("loanPayment"))
  });
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearStart(sim, actions) {
  const sabbaticalEnabled = sim.param("sabbaticalEnabled") === true;
  const sabbaticalAge = Number(sim.param("sabbaticalAge"));
  const retirementAge = Number(sim.param("retirementAge"));

  if (sabbaticalEnabled && !sabbaticalDone && sim.age >= sabbaticalAge && sim.age < sabbaticalAge + 1) {
    sabbaticalDone = true;
    actions.removeIncome("salary");
    actions.setExpenseBucket("sabbatical", Number(sim.param("sabbaticalTrip")), {
      discretionary: true
    });
    tripAdded = true;
    actions.setPhase("sabbatical");
    actions.markMilestone("Career sabbatical", { color: "#c084fc" });
    actions.log("Sabbatical year: salary paused; cash and taxable fund spending and the loan minimum.");
  } else if (tripAdded && sim.age >= sabbaticalAge + 1) {
    tripAdded = false;
    actions.removeExpenseBucket("sabbatical");
    actions.setIncome("salary", SALARY, { taxable: true, active: true, inflationIndexed: true });
    actions.setPhase("accumulating");
    actions.log("Back to work after a one-year unpaid sabbatical.");
  }

  if (!retired && sim.age >= retirementAge) {
    retired = true;
    actions.setPhase("retired");
    actions.removeIncome("salary");
    actions.markMilestone("Full FIRE", { color: "#22c55e" });
    actions.log("Retired at age " + sim.age + ".");
  }
}

/**
 * @param {FireSim} sim
 * @param {FireActions} actions
 */
function onYearEnd(sim, actions) {
  if (!loanPaid && sim.debtBalance("student-loan") <= 0.01) {
    loanPaid = true;
    actions.markMilestone("Student loan paid off", { color: "#22c55e" });
    actions.log("0%-interest student loan paid off.");
  }

  if (sim.phase() === "sabbatical") return;
  const excess = sim.balance("cash") - CASH_BUFFER;
  if (excess > 0) {
    actions.transfer("cash", "taxable", excess * 0.4);
    actions.transfer("cash", "tfsa", excess * 0.3);
    actions.transfer("cash", "rrsp", excess * 0.3);
  }
}
`;
