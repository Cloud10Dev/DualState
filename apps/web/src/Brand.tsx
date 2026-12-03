export function Brand() {
  return <img className="brand-wordmark" src="/brand/dualstate-logo-darkmode.svg" alt="DualState" />;
}

export function Startup() {
  return <div className="startup" role="status">
    <Brand />
    <div className="startup-progress" aria-hidden="true" />
    <p>Loading workspace…</p>
  </div>;
}
