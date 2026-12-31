"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, Building2, CheckCircle2, Clock3, CreditCard, Landmark, LoaderCircle, RefreshCw, ShieldCheck, Smartphone, WalletCards } from "lucide-react";
import { createClient, login, PortalPaymentResponse, TenantSubscription } from "../../lib/api";

declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => { open: () => void }; }
}

export default function SubscriptionPage() {
  const [data, setData] = useState<TenantSubscription | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [method, setMethod] = useState("UPI");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [scriptReady, setScriptReady] = useState(false);

  async function refresh(api = client) {
    if (!api) return;
    setData(await api.subscription());
  }
  useEffect(() => {
    let alive = true;
    login().then(async auth => {
      if (!alive) return;
      const api = createClient(auth.accessToken);
      setClient(api);
      if (!auth.permissions.includes("ManageSettings")) throw new Error("Please ask your shop owner to renew the subscription.");
      const current = await api.subscription();
      if (alive) setData(current);
    }).catch(e => { if (alive) setError(e instanceof Error ? e.message : "Could not load subscription details."); });
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => setScriptReady(true);
    script.onerror = () => setScriptReady(false);
    document.head.appendChild(script);
    return () => { alive = false; script.remove(); };
  }, []);

  async function startRazorpay() {
    if (!client || !data || !window.Razorpay) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const order = await client.createSubscriptionOrder();
      const checkout = new window.Razorpay({ key: order.keyId, amount: order.amountPaise, currency: order.currency,
        name: order.businessName, description: `${data.planName} subscription`, order_id: order.orderId,
        prefill: { email: order.billingEmail }, theme: { color: "#285fe8" },
        handler: async (result: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          setBusy(true);
          try { await client.verifySubscriptionPayment({ paymentId: order.paymentId, razorpayOrderId: result.razorpay_order_id, razorpayPaymentId: result.razorpay_payment_id, razorpaySignature: result.razorpay_signature }); setNotice("Payment confirmed. Your subscription is active."); await refresh(client); }
          catch (e) { setError(e instanceof Error ? e.message : "Payment verification is still pending. Refresh in a moment."); }
          finally { setBusy(false); }
        },
        modal: { ondismiss: () => setBusy(false) }
      });
      checkout.open();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not start payment."); setBusy(false); }
  }

  async function submitManual(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await client.submitManualSubscriptionPayment({ method, reference, notes });
      setReference(""); setNotes(""); setNotice("Payment submitted for review. Access will resume after the transfer is verified.");
      await refresh(client);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not submit payment details."); }
    finally { setBusy(false); }
  }

  const payment = data?.payments.find(item => item.status === "Pending" && item.method !== "Razorpay");
  if (!data) return <main className="subscription-page"><div className="subscription-loading"><LoaderCircle size={22}/>{error || "Loading subscription…"}</div></main>;
  const expired = data.billingOnly;
  const trial = data.status === "Trial";
  const testing = trial && !data.trialExpiryEnforced;
  const extended = trial && data.trialExpiryEnforced && data.renewsOn && new Date(`${data.renewsOn}T00:00:00+05:30`).getTime() <= Date.now();
  const upiLink = data.upiId ? `upi://pay?${new URLSearchParams({ pa: data.upiId, pn: "Pilot POS", am: data.amount.toFixed(2), cu: data.currency, tn: `${data.planName} subscription` })}` : null;
  const renewalLabel = data.renewsOn ? new Date(`${data.renewsOn}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "Not set";
  const history: PortalPaymentResponse[] = data.payments;
  return <main className="subscription-page">
    <header className="subscription-heading"><div><span className="subscription-eyebrow">PILOT ACCOUNT</span><h1>Subscription</h1><p>Manage your Pilot plan and payment details.</p></div><button type="button" className="subscription-refresh" onClick={() => void refresh()} disabled={busy}><RefreshCw size={16}/>Refresh</button></header>
    {error && <p role="alert" className="subscription-message error">{error}</p>}{notice && <p role="status" className="subscription-message success"><CheckCircle2 size={17}/>{notice}</p>}
    <section className={expired ? "subscription-status expired" : "subscription-status"}>
      <div className="subscription-status-icon">{expired ? <Clock3 size={23}/> : <BadgeCheck size={23}/>}</div>
      <div className="subscription-status-copy"><span>{expired ? "Subscription action needed" : testing ? "Your free testing access is active" : extended ? "Your extended trial is active" : trial ? "Your free trial is active" : "Your subscription is active"}</span><strong>{expired ? "Renew to continue using shop operations" : testing ? "Keep using Pilot while payments are being set up" : extended ? "Your 14-day extension is active" : trial ? `Initial trial ends ${renewalLabel}` : `Next renewal ${renewalLabel}`}</strong><small>{expired ? "Your shop data is safe. Renew below to restore access." : testing ? "There is no daily bill limit or payment required during testing." : trial ? "Your trial includes full access and a 14-day extension." : "Payments and renewal dates are managed securely."}</small></div>
      <span className={`subscription-status-pill ${data.status.toLowerCase()}`}>{data.status}</span>
    </section>
    <div className="subscription-grid">
      <section className="subscription-card subscription-plan-card"><div className="subscription-card-heading"><div className="subscription-icon blue"><Building2 size={18}/></div><div><h2>{data.planName} plan</h2><p>{data.billingIntervalMonths} month billing interval</p></div></div>
        <div className="subscription-price"><strong>{data.amount > 0 ? money(data.amount, data.currency) : "Contact us"}</strong>{data.amount > 0 && <span>per {data.billingIntervalMonths === 1 ? "month" : `${data.billingIntervalMonths} months`}</span>}</div>
        <div className="subscription-facts"><div><span>Billing email</span><strong>{data.billingEmail || "Not set"}</strong></div><div><span>Renewal date</span><strong>{renewalLabel}</strong></div></div>
        {payment && <div className="subscription-pending"><Clock3 size={16}/>A {payment.method === "UPI" ? "UPI" : "bank transfer"} payment is awaiting review.</div>}
        {data.amount <= 0 && <p className="subscription-help">Your subscription price has not been set. Contact Pilot support and we’ll configure the plan for your shop.</p>}
        {data.razorpayKeyId && <div className="subscription-secure-note"><ShieldCheck size={16}/>Card and UPI checkout is handled by Razorpay. Pilot never stores card details.</div>}
      </section>
      <section className="subscription-card"><div className="subscription-card-title"><div><span className="subscription-eyebrow">RENEW YOUR PLAN</span><h2>Choose a payment method</h2></div><WalletCards size={20}/></div>
        {data.amount > 0 ? <>
          {data.razorpayKeyId && <button type="button" className="subscription-pay-button" onClick={() => void startRazorpay()} disabled={busy || !scriptReady}>{busy ? <LoaderCircle size={17}/> : <CreditCard size={17}/>}Pay securely with Razorpay</button>}
          {(data.upiId || data.bankName) && <div className="subscription-method-divider"><span>Or pay by transfer</span></div>}
          {data.upiId && <div className="subscription-manual-method"><div className="subscription-method-title"><Smartphone size={17}/><strong>UPI</strong></div><p>Send <b>{money(data.amount, data.currency)}</b> to <strong>{data.upiId}</strong></p>{upiLink && data.currency === "INR" && <a className="subscription-upi-link" href={upiLink}>Open UPI app</a>}{data.paymentInstructions && <small>{data.paymentInstructions}</small>}<form onSubmit={submitManual}><input type="hidden" value="UPI"/><label>UPI transaction reference<input value={method === "UPI" ? reference : ""} onChange={e => { setMethod("UPI"); setReference(e.target.value); }} minLength={4} maxLength={160} placeholder="Enter UTR or transaction ID" required/></label><label className="subscription-payment-note">Note for Pilot (optional)<input value={notes} onChange={e => setNotes(e.target.value)} maxLength={500} placeholder="Transfer details"/></label><button type="submit" className="subscription-secondary-button" disabled={busy || method !== "UPI" || reference.trim().length < 4}>Submit UPI payment</button></form></div>}
          {data.bankName && <div className="subscription-manual-method"><div className="subscription-method-title"><Landmark size={17}/><strong>Bank transfer</strong></div><dl><div><dt>Bank</dt><dd>{data.bankName}</dd></div>{data.bankAccountName && <div><dt>Account name</dt><dd>{data.bankAccountName}</dd></div>}{data.bankAccountNumber && <div><dt>Account number</dt><dd>{data.bankAccountNumber}</dd></div>}{data.bankIfsc && <div><dt>IFSC</dt><dd>{data.bankIfsc}</dd></div>}</dl><form onSubmit={submitManual}><label>Bank transaction reference<input value={method === "BankTransfer" ? reference : ""} onChange={e => { setMethod("BankTransfer"); setReference(e.target.value); }} minLength={4} maxLength={160} placeholder="Enter UTR or transfer reference" required/></label><label className="subscription-payment-note">Note for Pilot (optional)<input value={notes} onChange={e => setNotes(e.target.value)} maxLength={500} placeholder="Transfer details"/></label><button type="submit" className="subscription-secondary-button" disabled={busy || method !== "BankTransfer" || reference.trim().length < 4}>Submit bank transfer</button></form></div>}
          {!data.razorpayKeyId && !data.upiId && !data.bankName && <p className="subscription-help">Payment methods are being configured. Testing access remains available without payment.</p>}
        </> : <p className="subscription-help">No payment can be started until Pilot support sets your plan price.</p>}
      </section>
    </div>
    <section className="subscription-card subscription-history"><div className="subscription-card-title"><div><span className="subscription-eyebrow">ACCOUNT ACTIVITY</span><h2>Payment history</h2></div></div>
      {history.length ? <div className="subscription-history-table"><table><thead><tr><th>Payment</th><th>Date</th><th>Method</th><th>Reference</th><th>Amount</th><th>Status</th></tr></thead><tbody>{history.map(item => <tr key={item.id}><td>{item.id.slice(0, 8).toUpperCase()}</td><td>{new Date(item.createdAtUtc).toLocaleDateString("en-IN")}</td><td>{item.method === "BankTransfer" ? "Bank transfer" : item.method}</td><td>{item.reference || item.providerPaymentId || "—"}</td><td>{money(item.amount, item.currency)}</td><td><span className={`subscription-status-pill ${item.status.toLowerCase()}`}>{item.status}</span></td></tr>)}</tbody></table></div> : <div className="subscription-history-empty">No subscription payments yet.</div>}
    </section>
    <p className="subscription-support">Need help? Contact Pilot support with your shop name: <strong>{data.tenantName}</strong>.</p>
  </main>;
}

function money(amount: number, currency: string) { return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount); }
