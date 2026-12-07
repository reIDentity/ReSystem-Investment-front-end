/**
 * Where an in-app notification leads and what its link says. Only known shapes
 * map to a page; any other href or event key, including kinds the backend adds
 * later, falls back to Activity, so a notification can never open an arbitrary URL.
 */
export type NotificationLink = { path: string; label: string };

const ID = "[a-zA-Z0-9_-]{1,100}";
const transactionHref = new RegExp(`^/transactions/(${ID})$`);
const supportHref = new RegExp(`^/support/(${ID})$`);
const projectHref = new RegExp(`^/projects/(${ID})$`);
const referralHref = /^\/(?:invest\/)?referrals(?:[/?#]|$)/;
const activityHref = /^\/invest\/activity(?:[?#]|$)/;
const intentKey = new RegExp(`^intent:(${ID}):`);
// Referral notices from the backend (all with href /invest/referrals):
// referral:choice:<commissionId> (a commission needs the shares-or-cash choice),
// referral:cash-paid:<claimId> and referral:cash-rejected:<claimId>.
// A backend without these notices simply sends none; any other key falls through.
const choiceKey = new RegExp(`^referral:choice:${ID}$`);
const referralKey = new RegExp(`^referral:(?:cash-paid|cash-rejected):${ID}$`);

export function notificationLink(href: string, eventKey?: string | null): NotificationLink {
  const key = typeof eventKey === "string" ? eventKey : "";
  // /transactions/<id> is the older INFRA transaction link. Those never appear in the multichain
  // Activity list, so they open Activity without asking it to find (and highlight) the id.
  if (transactionHref.test(href)) return { path: "/invest/activity", label: "View activity" };
  const support = href.match(supportHref);
  if (support) return { path: `/invest/support?ticket=${support[1]}`, label: "Open ticket" };
  const project = href.match(projectHref);
  if (project) return { path: `/invest/products/${project[1]}`, label: "View project" };
  if (choiceKey.test(key)) return { path: "/invest/referrals", label: "Choose payout" };
  if (referralKey.test(key) || referralHref.test(href)) return { path: "/invest/referrals", label: "View referrals" };
  const intent = key.match(intentKey);
  if (intent && activityHref.test(href)) return { path: `/invest/activity?intent=${intent[1]}`, label: "View transaction" };
  return { path: "/invest/activity", label: "View activity" };
}

export function notificationPath(href: string, eventKey?: string | null) {
  return notificationLink(href, eventKey).path;
}
