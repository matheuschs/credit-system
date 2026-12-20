export default function PageHero({ icon: Icon, tone = 'teal', title, subtitle, children }) {
  return (
    <div className="hero-head">
      <span className={`dash-icon hero-icon ${tone}`}><Icon size={30} aria-hidden="true" /></span>
      <div className="hero-text">
        <h1>{title}</h1>
        <p className="note">{subtitle}</p>
      </div>
      <div className="head-actions">{children}</div>
    </div>
  );
}
