"use client";

import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";

type PageHeaderProps = {
  title: string;
  titleBadge?: ReactNode;
  eyebrow?: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
};

export function PageHeader({ title, titleBadge, description, actions, className = "" }: PageHeaderProps) {
  return <header className={`topbar page-header ${className}`.trim()}>
    <div className="page-header-copy">
      <h1>{title}{titleBadge && <span className="page-header-count">{titleBadge}</span>}</h1>
      {description && <p className="muted">{description}</p>}
    </div>
    {actions && <div className="toolbar page-header-actions">{actions}</div>}
  </header>;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "quiet" | "danger" };

export function Button({ variant = "secondary", className = "", type = "button", ...props }: ButtonProps) {
  const variantClass = variant === "primary" ? "primary-link" : variant === "danger" ? "ghost-danger" : variant === "quiet" ? "ui-button-quiet" : "secondary-link";
  return <button {...props} type={type} className={`ui-button ${variantClass} ${className}`.trim()} />;
}

export function Field({ label, htmlFor, hint, error, children, className = "" }: { label: string; htmlFor?: string; hint?: string; error?: string; children: ReactNode; className?: string }) {
  const helpId = useId();
  return <label className={`ui-field ${className}`.trim()} htmlFor={htmlFor}>
    <span className="ui-field-label">{label}</span>
    {children}
    {hint && <span id={helpId} className="ui-field-hint">{hint}</span>}
    {error && <span className="ui-field-error" role="alert">{error}</span>}
  </label>;
}

export function Tabs<T extends string>({ label, value, items, onChange, className = "" }: { label: string; value: T; items: readonly T[]; onChange: (value: T) => void; className?: string }) {
  return <nav className={`ui-tabs ${className}`.trim()} aria-label={label}>
    {items.map(item => <button key={item} type="button" className={value === item ? "active" : ""} aria-pressed={value === item} onClick={() => onChange(item)}>{item}</button>)}
  </nav>;
}

export function DataTable({ label, children, className = "" }: { label?: string; children: ReactNode; className?: string }) {
  return <div className={`table-scroll ui-data-table ${className}`.trim()} role={label ? "region" : undefined} aria-label={label} tabIndex={0}>{children}</div>;
}

export function CardList<T>({ items, render, getKey, label, className = "" }: { items: readonly T[]; render: (item: T, index: number) => ReactNode; getKey: (item: T, index: number) => string; label: string; className?: string }) {
  return <div className={`ui-card-list ${className}`.trim()} role="list" aria-label={label}>
    {items.map((item, index) => <div role="listitem" key={getKey(item, index)}>{render(item, index)}</div>)}
  </div>;
}

type DialogProps = { open: boolean; onClose: () => void; title: string; children: ReactNode; className?: string; footer?: ReactNode; describedBy?: string; modal?: boolean; closeDisabled?: boolean };

export function Dialog({ open, onClose, title, children, className = "", footer, describedBy, modal = true, closeDisabled = false }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeNotified = useRef(false);
  const titleId = useId();
  const requestClose = () => { if (closeDisabled || closeNotified.current) return; closeNotified.current = true; onClose(); };
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) { closeNotified.current = false; if (modal) element.showModal(); else element.show(); queueMicrotask(() => element.querySelector<HTMLButtonElement>(".ui-dialog-header button")?.focus()); }
    if (!open && element.open) element.close();
  }, [open, modal]);
  return <dialog ref={dialog} className={`ui-dialog ${className}`.trim()} aria-labelledby={titleId} aria-describedby={describedBy} onClick={event => { if (event.target === dialog.current) requestClose(); }} onCancel={event => { event.preventDefault(); requestClose(); }} onClose={() => { if (open) requestClose(); }}>
    <header className="ui-dialog-header"><h2 id={titleId}>{title}</h2><Button variant="quiet" className="icon-button" aria-label={`Close ${title}`} onClick={requestClose} disabled={closeDisabled}>×</Button></header>
    <div className="ui-dialog-body">{children}</div>
    {footer && <footer className="ui-dialog-footer">{footer}</footer>}
  </dialog>;
}

export function Sheet({ open, onClose, title, children, className = "", footer }: DialogProps) {
  return <Dialog open={open} onClose={onClose} title={title} className={`ui-sheet ${className}`.trim()} footer={footer}>{children}</Dialog>;
}

export function ConfirmDialog({ open, title, message, confirmLabel = "Confirm", danger = false, onConfirm, onCancel }: { open: boolean; title: string; message: string; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }) {
  const descriptionId = useId();
  return <Dialog open={open} onClose={onCancel} title={title} describedBy={descriptionId} footer={<><Button onClick={onCancel}>Cancel</Button><Button variant={danger ? "danger" : "primary"} onClick={onConfirm}>{confirmLabel}</Button></>}><p id={descriptionId}>{message}</p></Dialog>;
}

export function EmptyState({ title, description, action, className = "" }: { title: string; description?: string; action?: ReactNode; className?: string }) {
  return <section className={`ui-empty-state ${className}`.trim()} aria-label={title}>
    <strong>{title}</strong>
    {description && <p>{description}</p>}
    {action}
  </section>;
}

export function ErrorState({ message, onRetry, retryLabel = "Try again", loading = false, className = "" }: { message: string; onRetry?: () => void; retryLabel?: string; loading?: boolean; className?: string }) {
  return <div className={`ui-error-state sync-error ${className}`.trim()} role="alert">
    <span>{message}</span>
    {onRetry && <Button variant="secondary" onClick={onRetry} disabled={loading}>{loading ? "Retrying…" : retryLabel}</Button>}
  </div>;
}
