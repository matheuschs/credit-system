export default function Stat({ icon: Icon, tone, label, value, foot }) {
  return (
    <div className="tile static">
      <span className={`dash-icon ${tone}`}><Icon size={22} aria-hidden="true" /></span>
      <span className="dash-text">
        <span className="dash-label">{label}</span>
        <strong className="dash-value">{value}</strong>
        {foot && <span className="dash-foot">{foot}</span>}
      </span>
    </div>
  );
}
