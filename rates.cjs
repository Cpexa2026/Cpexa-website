const CHARTER_LAST_DAY = "2027-12-31"
const GRACE_MS = 30 * 24 * 60 * 60 * 1000

const AMOUNTS = {
  charterFirst: 24000,
  standardFirst: 39900,
  renewal: 29900,
}

function chicagoDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now)
  const value = (type) => parts.find((part) => part.type === type).value
  return `${value("year")}-${value("month")}-${value("day")}`
}

function charterOpen(now = new Date()) {
  return chicagoDay(now) <= CHARTER_LAST_DAY
}

function dollars(cents) {
  return `$${cents / 100}`
}

function enrollmentQuote({ now = new Date(), lapsed = false } = {}) {
  const charter = charterOpen(now) && !lapsed
  const firstCents = charter ? AMOUNTS.charterFirst : AMOUNTS.standardFirst
  return {
    kind: charter ? "charter" : "standard",
    firstCents,
    renewalCents: AMOUNTS.renewal,
    firstYear: firstCents / 100,
    renewal: AMOUNTS.renewal / 100,
    lookupKey: charter ? "cpexa-charter-240" : "cpexa-standard-399",
    productName: charter ? "CPEXA Charter Membership" : "CPEXA Membership",
  }
}

function publicPricing(now = new Date()) {
  const quote = enrollmentQuote({ now, lapsed: false })
  return {
    charterOpen: charterOpen(now),
    joining: quote.kind,
    firstYear: quote.firstYear,
    charterFirst: 240,
    standardFirst: 399,
    renewal: 299,
    charterSavings: "$159",
    charterPercent: "39.8%",
    renewalSavings: "$100",
    renewalPercent: "25.1%",
    renewalSentence: "CPEXA rewards your continued commitment to professional development with a preferred annual membership renewal rate of $299. Charter Membership pricing of $240 is available through December 31, 2027, offering first-year savings of approximately 40% off the standard membership rate of $399. Members who maintain continuous membership qualify for the preferred renewal rate.",
    grace: "A failed renewal payment has a 30-day grace period with full membership access. After that grace period, rejoining is at the standard membership rate of $399.",
    cancellation: "Cancellation keeps access through the end of the paid term. Membership fees are nonrefundable.",
  }
}

function justificationBody(fee) {
  return [
    "Hi [Manager's Name],",
    "",
    "I would like to request approval for an annual membership with CPEXA (Card Program Excellence & Advancement), a professional organization dedicated to advancing purchasing card and commercial payment professionals.",
    "",
    "Through CPEXA, I will have access to educational resources, industry insights, practical tools, expert guidance and professional networking opportunities that support my continued development and the effectiveness of our card program.",
    "",
    "This membership will help me:",
    "",
    "• Strengthen program controls, compliance and operational efficiency.",
    "• Stay informed about industry trends, emerging technologies and leading practices.",
    "• Identify opportunities for program improvement and cost savings.",
    "• Benchmark our program against internal performance measures and industry practices.",
    "• Expand my professional knowledge and connect with other commercial payment professionals.",
    "",
    `The current annual membership investment is ${fee}.`,
    "",
    "I believe this membership will provide valuable resources that I can apply directly to our program while supporting our organization's operational and strategic objectives.",
    "",
    "Thank you for considering my request.",
    "",
    "[Your Name]",
  ].join("\n")
}

function justification(now = new Date()) {
  const quote = enrollmentQuote({ now, lapsed: false })
  const fee = dollars(quote.firstCents)
  return {
    subject: "Professional Development Request – CPEXA Membership",
    fee,
    body: justificationBody(fee),
  }
}

function graceStart(subscription) {
  const invoice = subscription && subscription.latest_invoice
  if (!invoice || typeof invoice !== "object") return 0
  const transition = invoice.status_transitions && invoice.status_transitions.finalized_at
  const stamp = Number(transition || invoice.created || 0)
  return stamp > 0 ? stamp * 1000 : 0
}

function inGrace(subscription, now = Date.now()) {
  if (!subscription || subscription.status !== "past_due") return false
  const start = graceStart(subscription)
  if (!start) return false
  return now < start + GRACE_MS
}

module.exports = {
  AMOUNTS,
  GRACE_MS,
  charterOpen,
  enrollmentQuote,
  publicPricing,
  justification,
  inGrace,
  graceStart,
}
