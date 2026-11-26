import Link from 'next/link';
import { Inbox } from 'lucide-react';
import s from './kit.module.css';

/**
 * What a list shows when there is nothing in it yet: what it's for, in one
 * plain sentence, and the one thing to do next.
 *
 *   <EmptyState icon={Rocket} title="No deployments yet" text="…" action={{ label: 'Deploy a site', href: '/deployer' }} />
 */
export default function EmptyState({ icon: Icon = Inbox, title, text, action, secondary, style }) {
  return (
    <section className={s.empty} style={style}>
      <div className={s.emptyInner}>
        <span className={s.emptyIcon}>
          <Icon size={20} aria-hidden="true" />
        </span>
        <h3 className={s.emptyTitle}>{title}</h3>
        {text ? <p className={s.emptyText}>{text}</p> : null}
        {action || secondary ? (
          <div className={s.emptyActions}>
            {action && action.label ? <ActionButton action={action} primary /> : action}
            {secondary ? <ActionButton action={secondary} /> : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function ActionButton({ action, primary = false }) {
  const cls = primary ? s.btnPrimary : s.btn;
  return action.href ? (
    <Link href={action.href} className={cls}>{action.label}</Link>
  ) : (
    <button type="button" className={cls} onClick={action.onClick}>{action.label}</button>
  );
}
