export function SectionCard({ step, title, hint, action, children, className = '' }) {
  return (
    <section className={`card ${className}`.trim()}>
      <header className="card-head">
        <div className="card-head-text">
          <h2 className="card-title">
            {step != null ? <span className="step-num">{step}</span> : null}
            {title}
          </h2>
          {hint ? <p className="card-hint">{hint}</p> : null}
        </div>
        {action || null}
      </header>
      {children}
    </section>
  )
}
